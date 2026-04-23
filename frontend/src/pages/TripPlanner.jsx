// Multi-step wizard: collects trip prefs then POST /trips/generate and navigates to the new trip.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { format, startOfDay } from 'date-fns';
import {
  MapPin, Calendar as CalendarIcon, Sparkles, TreePine, ArrowLeft,
  ArrowRight, Loader2, Building, Mountain, Utensils, Camera, Music,
  Heart, Bike, ShoppingBag, Waves, BookOpen, Leaf,
  Check, Plane, Users, Target,
} from 'lucide-react';
import api from '../services/api';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { Slider } from '../components/ui/slider';
import { Popover, PopoverTrigger, PopoverContent } from '../components/ui/popover';
import { Calendar } from '../components/ui/calendar';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '../components/ui/select';
import { cn, CURRENCY_SYMBOLS, formatCost } from '../lib/utils';
import PlaceAutocompleteInput from '../components/PlacesAutocomplete';

const INTERESTS = [
  { id: 'culture_history', label: 'Culture & History', icon: Building },
  { id: 'nature_outdoors', label: 'Nature & Outdoors', icon: Mountain },
  { id: 'food_dining', label: 'Food & Dining', icon: Utensils },
  { id: 'photography', label: 'Photography', icon: Camera },
  { id: 'music_nightlife', label: 'Music & Nightlife', icon: Music },
  { id: 'relaxation_wellness', label: 'Relaxation & Wellness', icon: Heart },
  { id: 'adventure_sports', label: 'Adventure Sports', icon: Bike },
  { id: 'shopping', label: 'Shopping', icon: ShoppingBag },
  { id: 'beaches_water', label: 'Beaches & Water', icon: Waves },
  { id: 'museums_art', label: 'Museums & Art', icon: BookOpen },
];

const TRAVEL_STYLES = [
  { id: 'budget', title: 'Budget', desc: 'Maximise experiences on a lean budget' },
  { id: 'balanced', title: 'Balanced', desc: 'Best mix of comfort and value' },
  { id: 'luxury', title: 'Luxury', desc: 'Premium experiences and comfort' },
  { id: 'eco_optimised', title: 'Eco-Optimised', desc: 'Minimum carbon, no flights under 1500 km', eco: true },
];

// Note: we intentionally no longer expose "accommodation lean" or "primary
// transport" pickers at plan time. The user picks an actual hotel and transport
// option after generation from the Stay and Travel tabs. The form keeps
// hotel_standard / mixed as harmless defaults for validation + as fallbacks
// inside the carbon engine until a real selection is committed.

// Friendly equivalence for the carbon budget slider, helps users grasp the scale.
function carbonBudgetLabel(kg) {
  if (kg <= 50) return '~ a vegan week of meals';
  if (kg <= 150) return '~ 1 short train trip across the UK';
  if (kg <= 400) return '~ 1 week eating typical UK meals';
  if (kg <= 800) return '~ 1 short-haul return flight (1 person)';
  if (kg <= 1500) return '~ 2 short-haul return flights';
  return '~ 1 long-haul return flight';
}

export default function TripPlanner() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);

  const [form, setForm] = useState({
    origin: '',
    destination: '',
    start_date: null,
    end_date: null,
    budget: 1000,
    currency: 'GBP',
    group_size: 1,
    interests: [],
    travel_style: 'balanced',
    accommodation_preference: 'hotel_standard',
    transport_preference: 'mixed',
    carbon_budget_enabled: false,
    carbon_budget_kg: 200,
  });

  const updateForm = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggleInterest = (id) => {
    setForm((prev) => ({
      ...prev,
      interests: prev.interests.includes(id)
        ? prev.interests.filter((i) => i !== id)
        : [...prev.interests, id],
    }));
  };

  // Gate the Next button per wizard step (dates, interests, etc.).
  const canNext = () => {
    if (step === 1) {
      return form.origin.trim().length >= 2 && form.destination.trim().length >= 2;
    }
    if (step === 2) return form.start_date && form.end_date && form.group_size >= 1;
    if (step === 3) return form.interests.length > 0;
    return true;
  };

  const handleGenerate = async () => {
    setLoading(true);
    try {
      // Strip UI-only flags; send ISO dates and optional carbon_budget_kg when enabled.
      const { carbon_budget_enabled, carbon_budget_kg, ...rest } = form;
      const payload = {
        ...rest,
        start_date: format(form.start_date, 'yyyy-MM-dd'),
        end_date: format(form.end_date, 'yyyy-MM-dd'),
        ...(carbon_budget_enabled ? { carbon_budget_kg } : {}),
      };
      const { data } = await api.post('/trips/generate', payload);
      toast.success('Itinerary generated!');
      navigate(`/trip/${data.trip.id}`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to generate itinerary');
    } finally {
      setLoading(false);
    }
  };

  const stepLabels = ['Route', 'Dates & Travellers', 'Interests', 'Preferences'];

  return (
    <div className="bg-gradient-to-br from-secondary/30 to-background py-8 min-h-[calc(100vh-4rem)]">
      <div className="max-w-3xl mx-auto px-4">
        {/* Progress */}
        <div className="mb-8">
          <div className="flex items-center justify-center gap-3 mb-3">
            {stepLabels.map((label, i) => (
              <React.Fragment key={label}>
                <div
                  className={cn(
                    'step-indicator',
                    step === i + 1 && 'active',
                    step > i + 1 && 'completed',
                    step < i + 1 && 'pending'
                  )}
                >
                  {step > i + 1 ? <Check className="w-4 h-4" /> : i + 1}
                </div>
                {i < 3 && (
                  <div className={cn('h-0.5 w-8 rounded', step > i + 1 ? 'bg-primary/30' : 'bg-muted')} />
                )}
              </React.Fragment>
            ))}
          </div>
          <p className="text-center text-sm text-muted-foreground">
            Step {step} of 4 — {stepLabels[step - 1]}
          </p>
        </div>

        {/* Step 1: Route (Origin → Destination) */}
        {step === 1 && (
          <Card className="border-border/50 shadow-soft">
            <CardHeader className="text-center">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-2">
                <MapPin className="w-6 h-6 text-primary" />
              </div>
              <CardTitle className="font-serif text-2xl">Where are you travelling?</CardTitle>
              <CardDescription>Choose where you're leaving from and where you want to go</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="mb-1 block">From</Label>
                <PlaceAutocompleteInput
                  icon={Plane}
                  placeholder="Start typing your departure city…"
                  value={form.origin}
                  onChange={(v) => updateForm('origin', v)}
                  autoFocus
                />
              </div>
              <div>
                <Label className="mb-1 block">To</Label>
                <PlaceAutocompleteInput
                  icon={MapPin}
                  placeholder="Where do you want to go?"
                  value={form.destination}
                  onChange={(v) => updateForm('destination', v)}
                />
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 2: Dates & Budget */}
        {step === 2 && (
          <Card className="border-border/50 shadow-soft">
            <CardHeader className="text-center">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-2">
                <CalendarIcon className="w-6 h-6 text-primary" />
              </div>
              <CardTitle className="font-serif text-2xl">When are you traveling?</CardTitle>
              <CardDescription>Select dates, group size and budget</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Start Date</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn('w-full justify-start text-left font-normal mt-1', !form.start_date && 'text-muted-foreground')}>
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {form.start_date ? format(form.start_date, 'PPP') : 'Pick a date'}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={form.start_date}
                        onSelect={(d) => updateForm('start_date', d)}
                        disabled={(d) => d < startOfDay(new Date())}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                <div>
                  <Label>End Date</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn('w-full justify-start text-left font-normal mt-1', !form.end_date && 'text-muted-foreground')}>
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {form.end_date ? format(form.end_date, 'PPP') : 'Pick a date'}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={form.end_date}
                        onSelect={(d) => updateForm('end_date', d)}
                        disabled={(d) => d <= (form.start_date || startOfDay(new Date()))}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              <div>
                <Label className="mb-2 flex items-center gap-2">
                  <Users className="w-4 h-4 text-muted-foreground" /> Group size
                </Label>
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => updateForm('group_size', Math.max(1, form.group_size - 1))}
                    disabled={form.group_size <= 1}
                    aria-label="Decrease group size"
                  >
                    −
                  </Button>
                  <Input
                    type="number"
                    min={1}
                    max={50}
                    value={form.group_size}
                    onChange={(e) => updateForm('group_size', Math.max(1, parseInt(e.target.value || '1', 10)))}
                    className="w-20 text-center h-10"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => updateForm('group_size', Math.min(50, form.group_size + 1))}
                    aria-label="Increase group size"
                  >
                    +
                  </Button>
                  <span className="text-sm text-muted-foreground ml-1">
                    {form.group_size === 1 ? 'Solo traveller' : `${form.group_size} travellers`}
                  </span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <Label>Budget</Label>
                  <Select value={form.currency} onValueChange={(v) => updateForm('currency', v)}>
                    <SelectTrigger className="w-24 h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="GBP">GBP (£)</SelectItem>
                      <SelectItem value="EUR">EUR (€)</SelectItem>
                      <SelectItem value="USD">USD ($)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="text-center mb-4">
                  <span className="text-4xl font-bold text-primary">
                    {formatCost(form.budget, form.currency)}
                  </span>
                </div>
                <Slider
                  value={[form.budget]}
                  onValueChange={([v]) => updateForm('budget', v)}
                  min={100}
                  max={10000}
                  step={100}
                />
                <div className="flex justify-between text-xs text-muted-foreground mt-1">
                  <span>{CURRENCY_SYMBOLS[form.currency]}100</span>
                  <span>{CURRENCY_SYMBOLS[form.currency]}10,000</span>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 3: Interests */}
        {step === 3 && (
          <Card className="border-border/50 shadow-soft">
            <CardHeader className="text-center">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-2">
                <Sparkles className="w-6 h-6 text-primary" />
              </div>
              <CardTitle className="font-serif text-2xl">What interests you?</CardTitle>
              <CardDescription>Select all that apply</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3">
                {INTERESTS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleInterest(id)}
                    className={cn('interest-tag', form.interests.includes(id) && 'selected')}
                  >
                    <Icon className="w-4 h-4" />
                    {label}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 4: Preferences */}
        {step === 4 && (
          <Card className="border-border/50 shadow-soft">
            <CardHeader className="text-center">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-2">
                <TreePine className="w-6 h-6 text-primary" />
              </div>
              <CardTitle className="font-serif text-2xl">Customise your trip</CardTitle>
              <CardDescription>Set your travel style and preferences</CardDescription>
            </CardHeader>
            <CardContent className="space-y-8">
              {/* Travel Style */}
              <div>
                <Label className="text-base font-semibold mb-3 block">Travel Style</Label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {TRAVEL_STYLES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => updateForm('travel_style', s.id)}
                      className={cn(
                        'p-4 rounded-xl border-2 text-left transition-all relative',
                        form.travel_style === s.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/30'
                      )}
                    >
                      {s.eco && (
                        <span className="absolute -top-2 -right-2 bg-green-100 text-green-700 text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex items-center gap-0.5">
                          <Leaf className="w-2.5 h-2.5" />eco
                        </span>
                      )}
                      <div className="flex items-center gap-2 mb-1">
                        <div className={cn(
                          'w-4 h-4 rounded-full border-2',
                          form.travel_style === s.id ? 'border-primary bg-primary' : 'border-muted-foreground'
                        )}>
                          {form.travel_style === s.id && (
                            <div className="w-full h-full rounded-full flex items-center justify-center">
                              <div className="w-1.5 h-1.5 rounded-full bg-white" />
                            </div>
                          )}
                        </div>
                        <span className="font-medium text-sm">{s.title}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{s.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Carbon-Budget Mode (NOVELTY) */}
              <div className="rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 p-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <Target className="w-5 h-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <Label className="text-base font-semibold">Carbon-Budget Mode</Label>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Set a maximum CO₂ ceiling — the AI will hard-prioritise low-carbon options to stay within it.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={form.carbon_budget_enabled}
                        onClick={() => updateForm('carbon_budget_enabled', !form.carbon_budget_enabled)}
                        className={cn(
                          'relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0',
                          form.carbon_budget_enabled ? 'bg-primary' : 'bg-muted'
                        )}
                      >
                        <span
                          className={cn(
                            'inline-block h-5 w-5 transform rounded-full bg-white transition-transform',
                            form.carbon_budget_enabled ? 'translate-x-5' : 'translate-x-0.5'
                          )}
                        />
                      </button>
                    </div>
                    {form.carbon_budget_enabled && (
                      <div className="mt-4 space-y-2">
                        <div className="flex items-baseline justify-between">
                          <span className="text-2xl font-bold text-primary">{form.carbon_budget_kg} kg CO₂</span>
                          <span className="text-xs text-muted-foreground">{carbonBudgetLabel(form.carbon_budget_kg)}</span>
                        </div>
                        <Slider
                          value={[form.carbon_budget_kg]}
                          onValueChange={([v]) => updateForm('carbon_budget_kg', v)}
                          min={25}
                          max={2000}
                          step={25}
                        />
                        <div className="flex justify-between text-[11px] text-muted-foreground">
                          <span>25 kg (very strict)</span>
                          <span>Paris-aligned: ~46 kg / week / person</span>
                          <span>2 t (loose)</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* "Accommodation lean" and "Primary transport" pickers used to
                  live here. Removed in v3 — the user now picks a real hotel
                  and transport option on the trip page (Stay and Travel tabs)
                  where each option shows its own CO₂ estimate. */}
            </CardContent>
          </Card>
        )}

        {/* Navigation */}
        <div className="flex justify-between mt-6">
          {step > 1 ? (
            <Button variant="outline" className="rounded-full px-6 gap-2" onClick={() => setStep(step - 1)}>
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
          ) : (
            <div />
          )}

          {step < 4 ? (
            <Button
              className="rounded-full px-6 gap-2"
              onClick={() => setStep(step + 1)}
              disabled={!canNext()}
            >
              Continue
              <ArrowRight className="w-4 h-4" />
            </Button>
          ) : (
            <Button
              className="rounded-full px-8 gap-2"
              onClick={handleGenerate}
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Generate Itinerary
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
