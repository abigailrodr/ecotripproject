// Single trip detail: itinerary tabs, map, expenses, transport/hotel selection, PDF export, edit mode.
import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { jsPDF } from 'jspdf';
import {
  ChevronLeft, Calendar, Cloud, Leaf, Plane, Building, Download,
  Clock, MapPin, DollarSign, Trash2, Plus,
  Utensils, Camera, Mountain, ShoppingBag, Music as MusicIcon, Ticket,
  Coffee, Footprints, Landmark, UmbrellaOff, Waves, Compass, Star, Users, Sun,
  Pencil, TrendingDown, TrendingUp, Minus, ExternalLink, Globe,
  Target, AlertTriangle, Sparkles, RefreshCcw,
} from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import api from '../services/api';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { Skeleton } from '../components/ui/skeleton';
import { formatCost, cn, resolveImageUrl, safeUrl } from '../lib/utils';
import ItineraryEditor from '../components/ItineraryEditor';
import {
  computeTripCarbon, computeGreenScore, ecoAlternativesForLeg, haversineKm,
  getAccommodationFactor,
} from '../lib/carbonEngine';
import { useEmissionFactors } from '../hooks/useEmissionFactors';

const defaultIcon = L.icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const ACTIVITY_ICONS = {
  museum: Landmark, restaurant: Utensils, outdoor_activity: Mountain,
  shopping: ShoppingBag, tour: Compass, entertainment_venue: Ticket,
  cafe: Coffee, hiking: Footprints, cultural_site: Landmark,
  beach: UmbrellaOff, adventure_sport: Waves, spa_wellness: Waves,
  theme_park: Ticket, photography: Camera, music: MusicIcon,
};

const EXPENSE_CATEGORIES = ['transport', 'accommodation', 'food', 'activities', 'shopping', 'other'];

export default function TripView() {
  const { tripId } = useParams();
  // Resolved emission factors from the backend (DEFAULT_FACTORS overlaid with
  // any admin overrides). Used for ALL client-side live calculations so the
  // in-browser banner stays in lockstep with what the backend would compute.
  const factors = useEmissionFactors();
  const [trip, setTrip] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expenseDialogOpen, setExpenseDialogOpen] = useState(false);
  const [newExpense, setNewExpense] = useState({
    category: 'food', description: '', amount: '', expense_date: format(new Date(), 'yyyy-MM-dd'),
  });
  // Budget-limit dialog state. We reuse trips.budget as the single source of
  // truth for "how much do you want to spend on this trip", so setting the
  // expense limit is really just editing that number from a friendlier place.
  const [budgetDialogOpen, setBudgetDialogOpen] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [draftDays, setDraftDays] = useState(null);
  const [saving, setSaving] = useState(false);
  // Tracks which hotel / transport row is mid-PUT to /selections so we can
  // disable just that card's button rather than locking the whole page.
  const [selectingTransportIdx, setSelectingTransportIdx] = useState(null);
  const [selectingHotelKey, setSelectingHotelKey] = useState(null);
  // True while the regenerate-from-AI request (triggered from the
  // demo-fallback banner) is in flight. Blocks the button to prevent the
  // user from spamming Gemini and burning the rate limiter.
  const [regenerating, setRegenerating] = useState(false);

  const fetchTrip = async () => {
    try {
      const { data } = await api.get(`/trips/${tripId}`);
      setTrip(data.trip);
    } catch {
      toast.error('Failed to load trip');
    }
  };

  const fetchExpenses = async () => {
    try {
      const { data } = await api.get(`/expenses/${tripId}`);
      setExpenses(data.expenses);
    } catch {
      /* may be no expenses yet */
    }
  };

  // Changing :tripId in the URL reloads both resources.
  useEffect(() => {
    Promise.all([fetchTrip(), fetchExpenses()]).finally(() => setLoading(false));
  }, [tripId]);

  const addExpense = async () => {
    try {
      const amount = parseFloat(newExpense.amount);
      await api.post('/expenses', {
        trip_id: parseInt(tripId),
        category: newExpense.category,
        description: newExpense.description,
        amount,
        currency: trip?.currency || 'GBP',
        expense_date: newExpense.expense_date,
      });

      // Decide whether this single addition pushes the user over their
      // budget for the first time, so we fire the "just crossed" toast once
      // rather than every subsequent expense after that.
      const budget = parseFloat(trip?.budget) || 0;
      const priorTotal = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
      const newTotal = priorTotal + (isNaN(amount) ? 0 : amount);
      const justCrossed = budget > 0 && priorTotal <= budget && newTotal > budget;

      setExpenseDialogOpen(false);
      setNewExpense({ category: 'food', description: '', amount: '', expense_date: format(new Date(), 'yyyy-MM-dd') });
      await fetchExpenses();

      if (justCrossed) {
        const over = newTotal - budget;
        toast.error(
          `You have crossed your budget by ${formatCost(over, trip.currency)} (${formatCost(newTotal, trip.currency)} spent of ${formatCost(budget, trip.currency)}).`,
          { duration: 7000 }
        );
      } else {
        toast.success('Expense added');
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to add expense');
    }
  };

  const deleteExpense = async (id) => {
    try {
      await api.delete(`/expenses/${id}`);
      toast.success('Expense deleted');
      fetchExpenses();
    } catch {
      toast.error('Failed to delete expense');
    }
  };

  const openBudgetDialog = () => {
    setBudgetDraft(String(trip?.budget ?? ''));
    setBudgetDialogOpen(true);
  };

  const saveBudget = async () => {
    const amount = parseFloat(budgetDraft);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter a positive amount');
      return;
    }
    setBudgetSaving(true);
    try {
      const { data } = await api.put(`/trips/${tripId}`, { budget: amount });
      setTrip(data.trip);
      setBudgetDialogOpen(false);
      toast.success(`Budget limit set to ${formatCost(amount, trip.currency)}`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update budget');
    } finally {
      setBudgetSaving(false);
    }
  };

  // --- Budget tracking (expenses vs trip.budget) ---
  const expenseTotal = useMemo(() => expenses.reduce((s, e) => s + parseFloat(e.amount), 0), [expenses]);
  const budgetLimit = parseFloat(trip?.budget) || 0;
  const overBudget = budgetLimit > 0 && expenseTotal > budgetLimit;
  const budgetProgressPct = budgetLimit > 0 ? Math.min(999, (expenseTotal / budgetLimit) * 100) : 0;

  // Live (optimistic) carbon recalc while editing — runs purely on the client.
  // Mirrors the resolution precedence inside the backend's recalculateTrip:
  //   selected_* (committed)  >  itinerary.main_journey_mode (legacy edit)
  //                           >  preference dropdown (default)
  // so the banner reflects exactly what the backend will save on Save.
  const liveCarbon = useMemo(() => {
    if (!editMode || !trip || !draftDays) return null;
    const sel = trip.selected_transport;
    const selHotel = trip.selected_hotel;
    return computeTripCarbon({
      origin_geo: trip.itinerary?.origin_geo,
      destination_geo: trip.itinerary?.destination_geo,
      group_size: trip.group_size,
      accommodation_preference: selHotel?.eco_rating || trip.accommodation_preference,
      transport_preference: trip.transport_preference,
      main_journey_mode: sel?.mode || trip.itinerary?.main_journey_mode,
      days: draftDays,
    }, factors);
  }, [editMode, draftDays, trip, factors]);

  const startEdit = () => {
    setDraftDays(JSON.parse(JSON.stringify(trip.itinerary?.days || [])));
    setEditMode(true);
  };
  const cancelEdit = () => { setEditMode(false); setDraftDays(null); };

  const saveEdit = async () => {
    if (!trip) return;
    setSaving(true);
    try {
      const newItinerary = { ...trip.itinerary, days: draftDays };
      const { data } = await api.post(`/trips/${tripId}/recalculate`, {
        itinerary: newItinerary, persist: true,
      });
      toast.success(`Saved — total ${data.total_carbon_kg} kg CO₂, score ${data.green_score}/100`);
      setTrip(data.trip);
      setEditMode(false);
      setDraftDays(null);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save itinerary');
    } finally {
      setSaving(false);
    }
  };

  /**
   * Apply an eco swap for a specific activity: change its transport_mode,
   * call /recalculate with persist=true, then refresh the trip.
   */
  const applyEcoSwap = async (dayIdx, actIdx, newMode) => {
    if (!trip?.itinerary?.days) return;
    const days = JSON.parse(JSON.stringify(trip.itinerary.days));
    const act = days[dayIdx]?.activities?.[actIdx];
    if (!act) return;
    act.transport_mode = newMode;
    const newItinerary = { ...trip.itinerary, days };
    try {
      const { data } = await api.post(`/trips/${tripId}/recalculate`, {
        itinerary: newItinerary, persist: true,
      });
      setTrip(data.trip);
      toast.success(`Swapped to ${newMode.replace(/_/g, ' ')} — new total ${data.total_carbon_kg} kg CO₂ (score ${data.green_score}/100)`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to apply swap');
    }
  };

  /**
   * Map a Gemini-generated hotel object onto one of the carbon engine's
   * accommodation buckets. Used to (a) show an estimated CO₂ on each card
   * and (b) feed the right factor to the engine when the user commits.
   *
   * Heuristic: explicit eco_certified flag wins; otherwise infer from the
   * name (hostel/lodge keywords) and the price band.
   */
  const inferAccomType = (hotel) => {
    if (!hotel) return 'hotel_standard';
    const name = (hotel.hotel_name || '').toLowerCase();
    if (hotel.eco_certified) return 'eco_lodge';
    if (/hostel/.test(name)) return 'hostel';
    if (/(camping|campsite|tent)/.test(name)) return 'camping';
    if (/(airbnb|apartment|flat|guesthouse|b&b|bnb)/.test(name)) return 'airbnb';
    if (/(eco|green|sustainable|lodge)/.test(name)) return 'eco_lodge';
    // Strip currency symbols and parse the leading number.
    const priceNum = parseFloat(String(hotel.price_per_night || '').replace(/[^0-9.]/g, '')) || 0;
    if (priceNum > 0 && priceNum < 80) return 'hotel_budget';
    if (priceNum > 200) return 'hotel_luxury';
    return 'hotel_standard';
  };

  /**
   * Estimated CO₂ for a given hotel option, using the same engine the
   * backend will use when the user actually commits. Lets the cards show
   * a comparable carbon badge before any selection is made.
   */
  const estimateHotelCarbon = (hotel) => {
    if (!trip) return null;
    const numDays = (trip.itinerary?.days?.length) || 1;
    const nights = Math.max(1, numDays - 1);
    const groupSize = trip.group_size || 1;
    const accType = inferAccomType(hotel);
    const factor = getAccommodationFactor(accType, factors);
    const cap = { hostel: 1, camping: 4, eco_lodge: 2.5, airbnb: 2.5, hotel_budget: 2, hotel_standard: 2, hotel_luxury: 2 }[accType] || 2;
    const rooms = Math.max(1, Math.ceil(groupSize / cap));
    return { kg: parseFloat((nights * factor * rooms).toFixed(1)), nights, rooms, accType };
  };

  /** Stable key for a hotel within the itinerary (name + index). */
  const hotelKey = (h, i) => `${h?.hotel_name || ''}|${i}`;

  const sameTransport = (a, b) => a && b && a.mode === b.mode && (a.provider || '') === (b.provider || '');
  const sameHotel = (a, b) => a && b && (a.hotel_name === b.hotel_name);

  // PUT /trips/:id/selections merges transport + recomputes carbon server-side.
  const selectTransport = async (opt, idx) => {
    if (!trip) return;
    setSelectingTransportIdx(idx);
    try {
      const payload = {
        selected_transport: {
          mode: opt.mode,
          provider: opt.provider || null,
          label: opt.label || null,
          duration_hours: opt.duration_hours ?? null,
          price_estimate: opt.price_estimate || null,
          eco_verdict: opt.eco_verdict || null,
          one_way_km: opt.one_way_km ?? null,
          estimated_carbon_kg: opt.estimated_carbon_kg ?? null,
          booking_hint: opt.booking_hint || null,
        },
      };
      const { data } = await api.put(`/trips/${tripId}/selections`, payload);
      setTrip(data.trip);
      toast.success(`Travel set to ${opt.provider || opt.mode} — total now ${data.total_carbon_kg} kg CO₂`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update travel choice');
    } finally {
      setSelectingTransportIdx(null);
    }
  };

  const clearTransport = async () => {
    if (!trip) return;
    setSelectingTransportIdx('clear');
    try {
      const { data } = await api.put(`/trips/${tripId}/selections`, { selected_transport: null });
      setTrip(data.trip);
      toast.success('Travel choice cleared');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to clear travel choice');
    } finally {
      setSelectingTransportIdx(null);
    }
  };

  // eco_rating maps to an accommodation bucket for the carbon engine (inferAccomType).
  const selectHotel = async (hotel, key) => {
    if (!trip) return;
    setSelectingHotelKey(key);
    const accType = inferAccomType(hotel);
    try {
      const payload = {
        selected_hotel: {
          hotel_name: hotel.hotel_name,
          hotel_address: hotel.hotel_address || null,
          price_per_night: hotel.price_per_night || null,
          eco_rating: accType,           // engine bucket — see inferAccomType
          eco_certified: !!hotel.eco_certified,
          rating: hotel.rating ?? null,
          booking_url: hotel.booking_url || hotel.website_url || null,
        },
      };
      const { data } = await api.put(`/trips/${tripId}/selections`, payload);
      setTrip(data.trip);
      toast.success(`Stay set to ${hotel.hotel_name} — total now ${data.total_carbon_kg} kg CO₂`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update stay choice');
    } finally {
      setSelectingHotelKey(null);
    }
  };

  const clearHotel = async () => {
    if (!trip) return;
    setSelectingHotelKey('clear');
    try {
      const { data } = await api.put(`/trips/${tripId}/selections`, { selected_hotel: null });
      setTrip(data.trip);
      toast.success('Stay choice cleared');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to clear stay choice');
    } finally {
      setSelectingHotelKey(null);
    }
  };

  // Retry the itinerary generation via Gemini (from the demo-fallback banner).
  // The backend endpoint invalidates this trip's Gemini cache entry first so
  // the retry has a real chance of succeeding rather than replaying the demo.
  const regenerateWithAI = async () => {
    if (regenerating) return;
    setRegenerating(true);
    try {
      const { data } = await api.post(`/trips/${tripId}/regenerate`);
      setTrip(data.trip);
      if (data.demo_mode) {
        toast.warning('AI is still unavailable — showing a sample itinerary again. Please try later.');
      } else {
        toast.success('Itinerary regenerated with AI.');
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to regenerate. Please try again later.');
    } finally {
      setRegenerating(false);
    }
  };

  const markers = useMemo(() => {
    if (!trip?.itinerary?.days) return [];
    const m = [];
    trip.itinerary.days.forEach((day) => {
      day.activities?.forEach((act) => {
        if (act.latitude && act.longitude) {
          m.push({ ...act, day: day.day });
        }
      });
    });
    return m;
  }, [trip]);

  const mapCenter = useMemo(() => {
    if (trip?.itinerary?.destination_geo) {
      return [trip.itinerary.destination_geo.latitude, trip.itinerary.destination_geo.longitude];
    }
    if (markers.length > 0) return [markers[0].latitude, markers[0].longitude];
    return [48.8566, 2.3522];
  }, [trip, markers]);

  const exportPDF = () => {
    if (!trip) return;
    const doc = new jsPDF();
    const currency = trip.currency || 'GBP';

    doc.setTextColor(46, 92, 85);
    doc.setFontSize(24);
    doc.text(`EcoTrip: ${trip.destination}`, 20, 25);

    doc.setTextColor(100, 100, 100);
    doc.setFontSize(10);
    doc.text(`${format(new Date(trip.start_date), 'PPP')} — ${format(new Date(trip.end_date), 'PPP')}`, 20, 35);
    doc.text(`Budget: ${formatCost(trip.budget, currency)}  |  Carbon: ${trip.total_carbon_kg} kg CO₂  |  Green Score: ${trip.green_score}/100`, 20, 42);

    let y = 55;
    if (trip.itinerary?.days) {
      for (const day of trip.itinerary.days) {
        if (y > 260) { doc.addPage(); y = 20; }
        doc.setTextColor(46, 92, 85);
        doc.setFontSize(14);
        doc.text(`Day ${day.day}: ${day.theme}`, 20, y);
        y += 8;

        doc.setTextColor(60, 60, 60);
        doc.setFontSize(9);
        for (const act of (day.activities || [])) {
          if (y > 270) { doc.addPage(); y = 20; }
          doc.text(`${act.time} — ${act.title}`, 25, y);
          y += 5;
          doc.setTextColor(130, 130, 130);
          doc.text(`${act.location || ''}  |  ${formatCost(act.estimated_cost, currency)}  |  ${act.carbon_kg} kg CO₂`, 30, y);
          doc.setTextColor(60, 60, 60);
          y += 7;
        }
        y += 4;
      }
    }

    doc.save(`EcoTrip-${trip.destination.replace(/[^a-zA-Z0-9]/g, '-')}.pdf`);
    toast.success('PDF exported');
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-12 w-96" />
        <div className="grid grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (!trip) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center">
        <p className="text-muted-foreground">Trip not found</p>
        <Link to="/dashboard"><Button className="mt-4 rounded-full">Back to Dashboard</Button></Link>
      </div>
    );
  }

  const itinerary = trip.itinerary;
  const cb = itinerary?.carbon_breakdown || {};

  const statCards = [
    { label: 'Total Carbon', value: `${trip.total_carbon_kg} kg`, icon: Cloud, bg: 'bg-primary/10', color: 'text-primary' },
    { label: 'Green Score', value: `${trip.green_score}/100`, icon: Leaf, bg: trip.green_score >= 70 ? 'bg-green-100' : trip.green_score >= 40 ? 'bg-yellow-100' : 'bg-red-100', color: trip.green_score >= 70 ? 'text-green-600' : trip.green_score >= 40 ? 'text-yellow-600' : 'text-red-600' },
    { label: 'Transport CO₂', value: `${(cb.transport || 0).toFixed(1)} kg`, icon: Plane, bg: 'bg-blue-100', color: 'text-blue-600' },
    { label: 'Lodging CO₂', value: `${(cb.accommodation || 0).toFixed(1)} kg`, icon: Building, bg: 'bg-purple-100', color: 'text-purple-600' },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between mb-6">
        <div>
          <Link to="/dashboard">
            <Button variant="ghost" size="sm" className="gap-1 mb-2 -ml-2">
              <ChevronLeft className="w-4 h-4" /> Dashboard
            </Button>
          </Link>
          <h1 className="font-serif text-3xl md:text-4xl font-bold text-foreground tracking-tight">
            {trip.destination}
          </h1>
          <div className="flex flex-wrap gap-4 text-sm text-muted-foreground mt-2">
            <span className="flex items-center gap-1">
              <Calendar className="w-4 h-4" />
              {format(new Date(trip.start_date), 'PPP')} — {format(new Date(trip.end_date), 'PPP')}
            </span>
            <span>{formatCost(trip.total_cost, trip.currency)} / {formatCost(trip.budget, trip.currency)} budget</span>
          </div>
        </div>
        <div className="flex gap-2 mt-4 sm:mt-0">
          {!editMode && (
            <Button variant="outline" className="rounded-full gap-2" onClick={startEdit}>
              <Pencil className="w-4 h-4" /> Edit itinerary
            </Button>
          )}
          <Button variant="outline" className="rounded-full gap-2" onClick={exportPDF}>
            <Download className="w-4 h-4" /> Export PDF
          </Button>
        </div>
      </div>

      {/* Live carbon delta banner (only while editing) */}
      {editMode && liveCarbon && (
        <LiveCarbonBanner trip={trip} live={liveCarbon} />
      )}

      {/* Sample itinerary when AI was unavailable — clearly labelled in the UI */}
      {trip?.itinerary?.demo_mode && (
        <div className="mb-6 p-4 rounded-2xl border-2 border-yellow-500/40 bg-yellow-50 dark:bg-yellow-500/10 flex items-start gap-3">
          <Sparkles className="w-5 h-5 text-yellow-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-yellow-900 dark:text-yellow-300">
              Sample itinerary (AI fallback)
            </p>
            <p className="text-sm text-yellow-800/90 dark:text-yellow-200/90 mt-0.5">
              {trip.itinerary.demo_reason || 'The AI service was unavailable, so this plan is a generic template. Retry to get a destination-specific itinerary.'}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full gap-2 flex-shrink-0 border-yellow-500/40"
            onClick={regenerateWithAI}
            disabled={regenerating}
          >
            <RefreshCcw className={cn('w-4 h-4', regenerating && 'animate-spin')} />
            {regenerating ? 'Retrying…' : 'Retry with AI'}
          </Button>
        </div>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        {statCards.map((s) => (
          <Card key={s.label} className="border-border/50 shadow-soft">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`w-10 h-10 rounded-full ${s.bg} flex items-center justify-center flex-shrink-0`}>
                <s.icon className={`w-5 h-5 ${s.color}`} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className="font-bold">{s.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tabs */}
      {/* Origin / Group summary */}
      {(itinerary?.origin || itinerary?.group_size) && (
        <div className="flex flex-wrap gap-3 mb-6 text-sm text-muted-foreground">
          {itinerary.origin && (
            <span className="flex items-center gap-1">
              <Plane className="w-4 h-4" /> From {itinerary.origin}
            </span>
          )}
          {itinerary.group_size && (
            <span className="flex items-center gap-1">
              <Users className="w-4 h-4" />
              {Number(itinerary.group_size) === 1 ? 'Solo traveller' : `${itinerary.group_size} travellers`}
            </span>
          )}
        </div>
      )}

      {/* Selection summary — shows what the user has committed to so far,
          with the corresponding CO₂ figure. Hidden until at least one
          selection exists, so first-time visitors aren't confused. */}
      {(trip.selected_transport || trip.selected_hotel) && (
        <Card className="border-primary/30 bg-primary/5 shadow-soft mb-6">
          <CardContent className="p-4 flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="text-sm">
              <p className="text-xs font-semibold text-primary uppercase tracking-wide">Your committed choices</p>
              <p className="text-xs text-muted-foreground mt-1">These drive the carbon total above.</p>
            </div>
            {trip.selected_transport && (
              <div className="flex items-center gap-2 text-sm">
                <Plane className="w-4 h-4 text-primary" />
                <span className="font-medium">
                  {trip.selected_transport.provider || trip.selected_transport.mode?.replace(/_/g, ' ')}
                </span>
                <Badge variant="secondary" className="text-xs">
                  {trip.selected_transport.eco_verdict || trip.selected_transport.mode?.replace(/_/g, ' ')}
                </Badge>
                <button
                  type="button"
                  onClick={clearTransport}
                  className="text-xs text-muted-foreground hover:text-foreground underline"
                  disabled={selectingTransportIdx !== null}
                >
                  change
                </button>
              </div>
            )}
            {trip.selected_hotel && (
              <div className="flex items-center gap-2 text-sm">
                <Building className="w-4 h-4 text-primary" />
                <span className="font-medium">{trip.selected_hotel.hotel_name}</span>
                {trip.selected_hotel.eco_certified && (
                  <Badge variant="outline" className="text-xs border-green-500 text-green-700">
                    <Leaf className="w-3 h-3 mr-1" /> Eco
                  </Badge>
                )}
                <button
                  type="button"
                  onClick={clearHotel}
                  className="text-xs text-muted-foreground hover:text-foreground underline"
                  disabled={selectingHotelKey !== null}
                >
                  change
                </button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="itinerary">
        <TabsList>
          <TabsTrigger value="itinerary">Itinerary</TabsTrigger>
          <TabsTrigger value="travel">Travel</TabsTrigger>
          <TabsTrigger value="hotels">Stay</TabsTrigger>
          <TabsTrigger value="map">Map</TabsTrigger>
          <TabsTrigger value="expenses">Expenses</TabsTrigger>
        </TabsList>

        {/* Itinerary Tab */}
        <TabsContent value="itinerary" className="space-y-6 mt-4">
          {editMode && draftDays ? (
            <ItineraryEditor
              trip={trip}
              draftDays={draftDays}
              onChangeDays={setDraftDays}
              onCancel={cancelEdit}
              onSave={saveEdit}
              saving={saving}
            />
          ) : (
          <>
          {itinerary?.days?.map((day, dayIdx) => (
            <Card key={day.day} className="border-border/50 shadow-soft">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-sm font-bold">
                      {day.day}
                    </div>
                    <div>
                      <CardTitle className="text-lg">Day {day.day}</CardTitle>
                      <p className="text-sm text-muted-foreground">{day.date} — {day.theme}</p>
                    </div>
                  </div>
                  <div className="text-right text-sm text-muted-foreground">
                    <p>{formatCost(day.daily_cost, trip.currency)}</p>
                    <p>{day.activities?.reduce((s, a) => s + (a.carbon_kg || 0), 0).toFixed(1)} kg CO₂</p>
                  </div>
                </div>
                {(day.day_plan || day.best_time_to_visit_day) && (
                  <div className="mt-3 space-y-1">
                    {day.day_plan && day.day_plan !== day.theme && (
                      <p className="text-sm text-foreground/80">{day.day_plan}</p>
                    )}
                    {day.best_time_to_visit_day && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <Sun className="w-3 h-3" /> Best time: {day.best_time_to_visit_day}
                      </p>
                    )}
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-3">
                {day.activities?.map((act, actIdx) => {
                  const IconComp = ACTIVITY_ICONS[act.type] || MapPin;
                  const name = act.place_name || act.title;
                  const details = act.place_details || act.description;
                  const address = act.place_address || act.location;
                  const img = act.place_image_url || act.photo_url;

                  // Compute eco swaps for the leg that gets us to this activity.
                  const prev = actIdx > 0 ? day.activities[actIdx - 1] : null;
                  let legKm = Number(act.transport_distance_km) || 0;
                  if (prev && prev.latitude != null && act.latitude != null) {
                    legKm = haversineKm(prev.latitude, prev.longitude, act.latitude, act.longitude);
                  }
                  const currentMode = act.transport_mode || 'walking';
                  const swaps = ecoAlternativesForLeg(currentMode, legKm, trip.group_size || 1, factors);
                  const topSwap = swaps[0];

                  return (
                    <div key={act.id} className="p-4 rounded-xl bg-secondary/30 hover:bg-secondary/50 transition-colors">
                      <div className="flex gap-4">
                        <div className="w-24 h-24 rounded-lg overflow-hidden flex-shrink-0 bg-primary/10 flex items-center justify-center relative">
                          {/* Icon sits underneath as a placeholder; the <img> */}
                          {/* covers it on success, or self-hides on error. */}
                          <IconComp className="w-8 h-8 text-muted-foreground" />
                          {img && (
                            <img
                              src={resolveImageUrl(img)}
                              alt={name}
                              className="absolute inset-0 w-full h-full object-cover"
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              loading="lazy"
                            />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-medium">
                                <span className="text-muted-foreground text-sm mr-2">{act.time}</span>
                                {name}
                              </p>
                              <p className="text-sm text-muted-foreground mt-0.5 line-clamp-3">{details}</p>
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="font-semibold text-sm">
                                {act.ticket_pricing || formatCost(act.estimated_cost, trip.currency)}
                              </p>
                              <p className="text-xs text-muted-foreground">{act.carbon_kg} kg CO₂</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-3 mt-2 text-xs text-muted-foreground">
                            {address && (
                              <span className="flex items-center gap-1">
                                <MapPin className="w-3 h-3" /> {address}
                              </span>
                            )}
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {act.time_travel_each_location || `${act.duration_hours}h`}
                            </span>
                            {act.best_time_to_visit && (
                              <span className="flex items-center gap-1">
                                <Sun className="w-3 h-3" /> {act.best_time_to_visit}
                              </span>
                            )}
                            {act.transport_mode && act.transport_mode !== 'walking' && (
                              <Badge variant="secondary" className="text-xs">{act.transport_mode}</Badge>
                            )}
                          </div>
                          {(safeUrl(act.website_url) || safeUrl(act.maps_url)) && (
                            <div className="flex flex-wrap gap-2 mt-2">
                              {safeUrl(act.website_url) && (
                                <a
                                  href={safeUrl(act.website_url)}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                >
                                  <Globe className="w-3 h-3" /> Website
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              {safeUrl(act.maps_url) && (
                                <a
                                  href={safeUrl(act.maps_url)}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                >
                                  <MapPin className="w-3 h-3" /> Open in Google Maps
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                      {act.eco_alternative && (
                        <div className="mt-3 p-2 rounded-lg bg-green-50 border border-green-200 flex items-start gap-2">
                          <Leaf className="w-4 h-4 text-green-600 flex-shrink-0 mt-0.5" />
                          <p className="text-xs text-green-700">
                            <span className="font-semibold">Eco tip:</span> {act.eco_alternative}
                          </p>
                        </div>
                      )}
                      {!editMode && topSwap && legKm > 0.1 && (
                        <div className="mt-3 p-3 rounded-xl border border-green-200 bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-950/30 dark:to-emerald-950/30 dark:border-green-900">
                          <div className="flex items-start justify-between gap-3 flex-wrap">
                            <div className="flex items-start gap-2">
                              <Leaf className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
                              <div>
                                <p className="text-sm font-semibold text-green-800 dark:text-green-300">
                                  Swap {currentMode.replace(/_/g, ' ')} → {topSwap.mode.replace(/_/g, ' ')}
                                </p>
                                <p className="text-xs text-green-700 dark:text-green-400 mt-0.5">
                                  Save {topSwap.savings_kg.toFixed(2)} kg CO₂e for this {legKm.toFixed(1)} km leg.
                                  {swaps.length > 1 && ` (+${swaps.length - 1} other option${swaps.length > 2 ? 's' : ''})`}
                                </p>
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              className="rounded-full gap-1 border-green-500 text-green-700 hover:bg-green-100 dark:hover:bg-green-900/40"
                              onClick={() => applyEcoSwap(dayIdx, actIdx, topSwap.mode)}
                            >
                              <Leaf className="w-3 h-3" /> Apply swap
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
          </>
          )}
        </TabsContent>

        {/* Travel Tab — main-journey transport options */}
        <TabsContent value="travel" className="mt-4">
          <Card className="border-border/50 shadow-soft">
            <CardHeader>
              <CardTitle className="text-lg">How will you get there?</CardTitle>
              <p className="text-sm text-muted-foreground">
                {itinerary?.transport_options?.length
                  ? 'Choose your main journey to lock in the carbon estimate. Options are ordered low → high carbon.'
                  : 'No transport options available for this trip.'}
              </p>
            </CardHeader>
            <CardContent>
              {itinerary?.transport_options?.length ? (
                <div className="grid md:grid-cols-2 gap-4">
                  {itinerary.transport_options.map((opt, i) => {
                    const isSelected = sameTransport(trip.selected_transport, opt);
                    const verdictColor = /low/i.test(opt.eco_verdict)
                      ? 'border-green-500 text-green-700 bg-green-50 dark:bg-green-950/30'
                      : /moderate/i.test(opt.eco_verdict)
                        ? 'border-yellow-500 text-yellow-700 bg-yellow-50 dark:bg-yellow-950/30'
                        : 'border-red-500 text-red-700 bg-red-50 dark:bg-red-950/30';
                    return (
                      <div
                        key={`${opt.mode}-${i}`}
                        className={cn(
                          'rounded-xl border p-4 flex flex-col gap-3 bg-background transition',
                          isSelected ? 'border-primary ring-2 ring-primary/30' : 'border-border/50'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold leading-tight">
                              {opt.label || `${opt.provider || ''} ${opt.mode.replace(/_/g, ' ')}`.trim()}
                            </p>
                            {opt.provider && opt.label && opt.label !== opt.provider && (
                              <p className="text-xs text-muted-foreground">{opt.provider}</p>
                            )}
                          </div>
                          <Badge variant="outline" className={cn('text-xs flex-shrink-0', verdictColor)}>
                            <Leaf className="w-3 h-3 mr-1" /> {opt.eco_verdict || 'Carbon n/a'}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-3 gap-3 text-xs">
                          <div>
                            <p className="text-muted-foreground">Duration</p>
                            <p className="font-semibold flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {opt.duration_hours != null ? `${opt.duration_hours}h` : '—'}
                            </p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Price</p>
                            <p className="font-semibold">{opt.price_estimate || '—'}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">CO₂ (return)</p>
                            <p className="font-semibold">
                              {opt.estimated_carbon_kg != null ? `${opt.estimated_carbon_kg} kg` : '—'}
                            </p>
                          </div>
                        </div>
                        {opt.notes && (
                          <p className="text-xs text-muted-foreground">{opt.notes}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-auto">
                          <Button
                            size="sm"
                            className="rounded-full gap-1"
                            variant={isSelected ? 'secondary' : 'default'}
                            disabled={isSelected || selectingTransportIdx !== null}
                            onClick={() => selectTransport(opt, i)}
                          >
                            {isSelected
                              ? (<><Leaf className="w-3 h-3" /> Selected</>)
                              : (selectingTransportIdx === i ? 'Saving…' : 'Select this')}
                          </Button>
                          {opt.booking_hint && (
                            <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                              <ExternalLink className="w-3 h-3" /> {opt.booking_hint}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-12">
                  <Plane className="w-10 h-10 mx-auto text-muted-foreground mb-2" />
                  <p className="text-muted-foreground text-sm">
                    Transport options weren't generated for this trip. Try regenerating from the planner.
                  </p>
                </div>
              )}
              <p className="text-xs text-muted-foreground mt-4">
                CO₂ estimates use DEFRA/DESNZ 2025 conversion factors × the route distance × your group size. They are advisory until you select an option.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Hotels Tab */}
        <TabsContent value="hotels" className="mt-4">
          <Card className="border-border/50 shadow-soft">
            <CardHeader>
              <CardTitle className="text-lg">Where will you stay?</CardTitle>
              <p className="text-sm text-muted-foreground">Pick a hotel to lock in your accommodation footprint.</p>
            </CardHeader>
            <CardContent>
              {itinerary?.hotels?.length ? (
                <div className="grid md:grid-cols-2 gap-4">
                  {itinerary.hotels.map((h, i) => {
                    const key = hotelKey(h, i);
                    const isSelected = sameHotel(trip.selected_hotel, h);
                    const carbon = estimateHotelCarbon(h);
                    return (
                      <div
                        key={key}
                        className={cn(
                          'rounded-xl border overflow-hidden bg-background transition',
                          isSelected ? 'border-primary ring-2 ring-primary/30' : 'border-border/50'
                        )}
                      >
                      <div className="h-40 bg-muted relative flex items-center justify-center">
                        {/* Icon placeholder under the image; image self-hides */}
                        {/* on load error so broken Gemini URLs degrade cleanly. */}
                        <Building className="w-10 h-10 text-muted-foreground" />
                        {h.hotel_image_url && (
                          <img
                            src={resolveImageUrl(h.hotel_image_url)}
                            alt={h.hotel_name}
                            className="absolute inset-0 w-full h-full object-cover"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                            loading="lazy"
                          />
                        )}
                      </div>
                      <div className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold">{h.hotel_name}</p>
                          {h.rating != null && (
                            <span className="flex items-center gap-1 text-sm text-yellow-600 flex-shrink-0">
                              <Star className="w-4 h-4 fill-yellow-500 text-yellow-500" /> {Number(h.rating).toFixed(1)}
                            </span>
                          )}
                        </div>
                        {h.hotel_address && (
                          <p className="text-xs text-muted-foreground flex items-start gap-1 mt-1">
                            <MapPin className="w-3 h-3 mt-0.5 flex-shrink-0" /> {h.hotel_address}
                          </p>
                        )}
                        {h.description && (
                          <p className="text-sm text-muted-foreground mt-2 line-clamp-2">{h.description}</p>
                        )}
                        <div className="flex items-center justify-between mt-3 flex-wrap gap-2">
                          {h.price_per_night && (
                            <p className="font-semibold text-sm">{h.price_per_night} <span className="text-xs text-muted-foreground font-normal">/ night</span></p>
                          )}
                          <div className="flex items-center gap-2 flex-wrap">
                            {carbon && (
                              <Badge
                                variant="outline"
                                className="text-xs"
                                title={`${carbon.nights} nights × ${carbon.rooms} room${carbon.rooms > 1 ? 's' : ''} (${carbon.accType.replace(/_/g, ' ')})`}
                              >
                                <Cloud className="w-3 h-3 mr-1" /> ~{carbon.kg} kg CO₂
                              </Badge>
                            )}
                            {h.eco_certified && (
                              <Badge variant="outline" className="text-xs border-green-500 text-green-700">
                                <Leaf className="w-3 h-3 mr-1" /> Eco-certified
                              </Badge>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-3 items-center">
                          <Button
                            size="sm"
                            className="rounded-full gap-1"
                            variant={isSelected ? 'secondary' : 'default'}
                            disabled={isSelected || selectingHotelKey !== null}
                            onClick={() => selectHotel(h, key)}
                          >
                            {isSelected
                              ? (<><Leaf className="w-3 h-3" /> Selected</>)
                              : (selectingHotelKey === key ? 'Saving…' : 'Select this stay')}
                          </Button>
                          {safeUrl(h.booking_url) && (
                            <a
                              href={safeUrl(h.booking_url)}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-secondary"
                            >
                              Book <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {safeUrl(h.website_url) && h.website_url !== h.booking_url && (
                            <a
                              href={safeUrl(h.website_url)}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-secondary"
                            >
                              <Globe className="w-3 h-3" /> Site
                            </a>
                          )}
                          {safeUrl(h.maps_url) ? (
                            <a
                              href={safeUrl(h.maps_url)}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-secondary"
                            >
                              <MapPin className="w-3 h-3" /> Map
                            </a>
                          ) : (
                            h.geo_coordinates?.latitude != null && h.geo_coordinates?.longitude != null && (
                              <a
                                href={`https://www.google.com/maps/search/?api=1&query=${h.geo_coordinates.latitude},${h.geo_coordinates.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-secondary"
                              >
                                <MapPin className="w-3 h-3" /> Map
                              </a>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-12">
                  <Building className="w-10 h-10 mx-auto text-muted-foreground mb-2" />
                  <p className="text-muted-foreground text-sm">No hotel suggestions yet for this trip.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Map Tab */}
        <TabsContent value="map" className="mt-4">
          <Card className="border-border/50 shadow-soft">
            <CardContent className="p-0">
              <div className="map-container">
                <MapContainer center={mapCenter} zoom={13} style={{ height: '100%', width: '100%' }}>
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  {markers.map((m) => (
                    <Marker key={m.id} position={[m.latitude, m.longitude]} icon={defaultIcon}>
                      <Popup>
                        <div className="text-sm">
                          <p className="font-semibold">{m.title}</p>
                          <p className="text-muted-foreground">Day {m.day} · {m.time}</p>
                          {m.location && <p className="text-muted-foreground">{m.location}</p>}
                        </div>
                      </Popup>
                    </Marker>
                  ))}
                </MapContainer>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Expenses Tab */}
        <TabsContent value="expenses" className="mt-4">
          <Card className="border-border/50 shadow-soft">
            <CardHeader>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <CardTitle className="text-lg">Expense Tracker</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    Total: <span className={cn('font-semibold', overBudget ? 'text-destructive' : 'text-foreground')}>
                      {formatCost(expenseTotal, trip.currency)}
                    </span>
                    {budgetLimit > 0 && (
                      <> &nbsp;of&nbsp; {formatCost(budgetLimit, trip.currency)} limit</>
                    )}
                  </p>
                  {budgetLimit > 0 && (
                    <div className="mt-2 w-full sm:w-72 h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          overBudget ? 'bg-destructive' : budgetProgressPct > 80 ? 'bg-yellow-500' : 'bg-primary'
                        )}
                        style={{ width: `${Math.min(100, budgetProgressPct)}%` }}
                      />
                    </div>
                  )}
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Button variant="outline" className="rounded-full gap-2" onClick={openBudgetDialog}>
                    <Target className="w-4 h-4" /> {budgetLimit > 0 ? 'Edit limit' : 'Set limit'}
                  </Button>
                  <Button className="rounded-full gap-2" onClick={() => setExpenseDialogOpen(true)}>
                    <Plus className="w-4 h-4" /> Add Expense
                  </Button>
                </div>
              </div>
              {overBudget && (
                <div className="mt-4 p-3 rounded-xl border border-destructive/40 bg-destructive/5 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                  <div className="text-sm">
                    <p className="font-semibold text-destructive">
                      You have crossed your budget by {formatCost(expenseTotal - budgetLimit, trip.currency)}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Spent {formatCost(expenseTotal, trip.currency)} of your {formatCost(budgetLimit, trip.currency)} limit. Edit the limit or remove expenses to get back on track.
                    </p>
                  </div>
                </div>
              )}
            </CardHeader>
            <CardContent>
              {expenses.length === 0 ? (
                <div className="text-center py-12">
                  <div className="w-16 h-16 rounded-full bg-muted mx-auto flex items-center justify-center mb-4">
                    <DollarSign className="w-8 h-8 text-muted-foreground" />
                  </div>
                  <p className="text-muted-foreground">No expenses recorded yet</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {expenses.map((exp) => (
                    <div key={exp.id} className="flex items-center gap-4 p-3 rounded-xl hover:bg-secondary/30 transition-colors">
                      <Badge className={`expense-${exp.category} border text-xs`}>{exp.category}</Badge>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">{exp.description || exp.category}</p>
                        <p className="text-xs text-muted-foreground">{format(new Date(exp.expense_date), 'PPP')}</p>
                      </div>
                      <p className="font-semibold text-sm">{formatCost(exp.amount, exp.currency || trip.currency)}</p>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="hover:text-destructive"
                        onClick={() => deleteExpense(exp.id)}
                        aria-label={`Delete expense: ${exp.description || exp.category}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Dialog open={expenseDialogOpen} onOpenChange={setExpenseDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add Expense</DialogTitle>
                <DialogDescription>Record a new expense for this trip</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div>
                  <Label>Category</Label>
                  <Select value={newExpense.category} onValueChange={(v) => setNewExpense({ ...newExpense, category: v })}>
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EXPENSE_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Description</Label>
                  <Input
                    className="mt-1"
                    placeholder="What was this expense for?"
                    value={newExpense.description}
                    onChange={(e) => setNewExpense({ ...newExpense, description: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Amount ({trip.currency})</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={newExpense.amount}
                    onChange={(e) => setNewExpense({ ...newExpense, amount: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Date</Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={newExpense.expense_date}
                    onChange={(e) => setNewExpense({ ...newExpense, expense_date: e.target.value })}
                  />
                </div>
                <Button className="w-full rounded-full" onClick={addExpense} disabled={!newExpense.amount}>
                  Save Expense
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Budget-limit dialog. Writes back to trips.budget via PUT /trips/:id
              so the figure persists across sessions and powers the warning
              banner + overshoot toast. */}
          <Dialog open={budgetDialogOpen} onOpenChange={setBudgetDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{budgetLimit > 0 ? 'Edit budget limit' : 'Set a budget limit'}</DialogTitle>
                <DialogDescription>
                  We'll warn you as soon as your tracked expenses exceed this amount. You can change it anytime.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div>
                  <Label>Budget limit ({trip.currency})</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="e.g. 1500"
                    value={budgetDraft}
                    onChange={(e) => setBudgetDraft(e.target.value)}
                    autoFocus
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    Currently spent: {formatCost(expenseTotal, trip.currency)}
                  </p>
                </div>
                <Button
                  className="w-full rounded-full"
                  onClick={saveBudget}
                  disabled={budgetSaving || !budgetDraft}
                >
                  {budgetSaving ? 'Saving…' : 'Save limit'}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * Floating banner shown only in edit mode. Recomputes carbon + green score
 * on the client every keystroke using the same engine the backend uses.
 */
function LiveCarbonBanner({ trip, live }) {
  const origTotal = Number(trip.total_carbon_kg) || 0;
  const newTotal = live.total_kg;
  const delta = newTotal - origTotal;
  const newScore = computeGreenScore(live.per_person_per_day_kg);
  const scoreDelta = newScore - (trip.green_score || 0);
  const TrendIcon = delta < -0.1 ? TrendingDown : delta > 0.1 ? TrendingUp : Minus;
  const trendColor = delta < -0.1 ? 'text-green-600' : delta > 0.1 ? 'text-red-600' : 'text-muted-foreground';
  return (
    <div className="sticky top-20 z-30 mb-4 p-4 rounded-2xl border-2 border-primary/30 bg-background/90 backdrop-blur shadow-lg">
      <div className="flex flex-wrap items-center gap-4 justify-between">
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Live carbon</p>
            <p className="font-semibold text-lg">{newTotal.toFixed(2)} kg CO₂</p>
            <p className={`text-xs ${trendColor} flex items-center gap-1`}>
              <TrendIcon className="w-3 h-3" />
              {delta >= 0 ? '+' : ''}{delta.toFixed(2)} kg vs saved
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Green score</p>
            <p className="font-semibold text-lg">{newScore}/100</p>
            <p className={`text-xs ${scoreDelta > 0 ? 'text-green-600' : scoreDelta < 0 ? 'text-red-600' : 'text-muted-foreground'}`}>
              {scoreDelta >= 0 ? '+' : ''}{scoreDelta} pts
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Per person / day</p>
            <p className="font-semibold text-lg">{live.per_person_per_day_kg.toFixed(2)} kg</p>
            <p className="text-xs text-muted-foreground">Paris budget: 6.6 kg</p>
          </div>
        </div>
        <div className="text-xs text-muted-foreground space-y-0.5 text-right">
          <div>Main journey: <span className="font-medium text-foreground">{live.main_journey.emissions_kg.toFixed(1)} kg</span></div>
          <div>Local transport: <span className="font-medium text-foreground">{live.local_transport_kg.toFixed(1)} kg</span></div>
          <div>Lodging: <span className="font-medium text-foreground">{live.accommodation_kg.toFixed(1)} kg</span></div>
          <div>Activities: <span className="font-medium text-foreground">{live.activities_kg.toFixed(1)} kg</span></div>
        </div>
      </div>
    </div>
  );
}
