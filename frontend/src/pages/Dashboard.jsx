// Home after login: summary stats, trip list, and carbon breakdown bars from the API.
import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  MapPin, Cloud, DollarSign, Leaf, PlusCircle, ChevronRight, Trash2,
  Plane, Building, TreePine, Calendar,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../App';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Skeleton } from '../components/ui/skeleton';
import { formatCost, getGreenScoreColor } from '../lib/utils';
import { format } from 'date-fns';

export default function Dashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);

  // Roll-up KPIs plus the user's trip list (same two calls as Analytics, smaller UI).
  const fetchData = async () => {
    try {
      const [statsRes, tripsRes] = await Promise.all([
        api.get('/stats/dashboard'),
        api.get('/trips'),
      ]);
      setStats(statsRes.data);
      setTrips(tripsRes.data.trips);
    } catch (err) {
      toast.error('Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const handleDelete = async (e, tripId) => {
    // Row is wrapped in <Link>; stop the delete click from navigating.
    e.preventDefault();
    e.stopPropagation();
    if (!confirm('Delete this trip?')) return;
    try {
      await api.delete(`/trips/${tripId}`);
      toast.success('Trip deleted');
      fetchData();
    } catch {
      toast.error('Failed to delete trip');
    }
  };

  const firstName = user?.name?.split(' ')[0] || 'Traveller'; // first word of display name

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <Skeleton className="h-10 w-64 mb-2" />
        <Skeleton className="h-5 w-48 mb-8" />
        <div className="dashboard-grid mb-8">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="stat-card-large h-32" />)}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  // Four headline numbers from GET /stats/dashboard.
  const statCards = [
    { label: 'Total Trips', value: stats?.total_trips || 0, icon: MapPin, color: 'text-primary', bg: 'bg-primary/10' },
    { label: 'Total Carbon', value: `${(stats?.total_carbon_kg || 0).toFixed(1)} kg`, icon: Cloud, color: 'text-primary', bg: 'bg-primary/10' },
    { label: 'Total Spent', value: formatCost(stats?.total_spent || 0), icon: DollarSign, color: 'text-accent', bg: 'bg-accent/10' },
    { label: 'Avg Green Score', value: stats?.avg_green_score || 0, icon: Leaf, color: 'text-green-600', bg: 'bg-green-100' },
  ];

  // Bar chart uses four buckets; local leg uses local_transport when set, else transport − main.
  const cb = stats?.carbon_breakdown || { main_journey: 0, local_transport: 0, transport: 0, accommodation: 0, activities: 0 };
  const main = cb.main_journey || 0;
  const local = cb.local_transport != null ? cb.local_transport : (cb.transport - main);
  const cbTotal = main + local + cb.accommodation + cb.activities || 1;
  const carbonBars = [
    { label: 'Main Journey', value: main, icon: Plane, color: 'bg-sky-500', pct: (main / cbTotal) * 100 },
    { label: 'Local Transport', value: local, icon: Plane, color: 'bg-blue-500', pct: (local / cbTotal) * 100 },
    { label: 'Accommodation', value: cb.accommodation, icon: Building, color: 'bg-purple-500', pct: (cb.accommodation / cbTotal) * 100 },
    { label: 'Activities', value: cb.activities, icon: TreePine, color: 'bg-green-500', pct: (cb.activities / cbTotal) * 100 },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-8">
        <div>
          <h1 className="font-serif text-3xl md:text-4xl font-bold text-foreground tracking-tight">
            Welcome, {firstName}
          </h1>
          <p className="text-muted-foreground mt-1">Here's your travel sustainability overview</p>
        </div>
        <Link to="/plan" className="mt-4 sm:mt-0">
          <Button className="rounded-full px-6 gap-2">
            <PlusCircle className="w-4 h-4" />
            Plan New Trip
          </Button>
        </Link>
      </div>

      {/* Stats */}
      <div className="dashboard-grid mb-8">
        {statCards.map((s) => (
          <Card key={s.label} className="stat-card-large border-border/50 shadow-soft">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">{s.label}</p>
                  <p className="text-2xl font-bold mt-1">{s.value}</p>
                </div>
                <div className={`w-12 h-12 rounded-full ${s.bg} flex items-center justify-center`}>
                  <s.icon className={`w-6 h-6 ${s.color}`} />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Carbon Breakdown */}
        <Card className="border-border/50 shadow-soft">
          <CardHeader>
            <CardTitle className="text-lg">Carbon Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {carbonBars.map((bar) => (
              <div key={bar.label}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2 text-sm">
                    <bar.icon className="w-4 h-4 text-muted-foreground" />
                    {bar.label}
                  </div>
                  <span className="text-sm font-medium">{bar.value.toFixed(1)} kg</span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className={`h-full ${bar.color} rounded-full transition-all duration-700`}
                    style={{ width: `${Math.min(bar.pct, 100)}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{bar.pct.toFixed(0)}%</p>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Trips List */}
        <Card className="lg:col-span-2 border-border/50 shadow-soft">
          <CardHeader>
            <CardTitle className="text-lg">Your Trips</CardTitle>
          </CardHeader>
          <CardContent>
            {trips.length === 0 ? (
              <div className="text-center py-12">
                <div className="w-16 h-16 rounded-full bg-muted mx-auto flex items-center justify-center mb-4">
                  <MapPin className="w-8 h-8 text-muted-foreground" />
                </div>
                <p className="text-muted-foreground mb-4">No trips yet. Start planning your first sustainable adventure!</p>
                <Link to="/plan">
                  <Button className="rounded-full px-6 gap-2">
                    <PlusCircle className="w-4 h-4" />
                    Plan Your First Trip
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {trips.map((trip) => (
                  <Link key={trip.id} to={`/trip/${trip.id}`} className="block">
                    <div className="flex items-center gap-4 p-4 rounded-xl hover:bg-secondary/50 transition-colors group">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                        <MapPin className="w-5 h-5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium group-hover:text-primary transition-colors truncate">
                          {trip.destination}
                        </p>
                        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground mt-1">
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {format(new Date(trip.start_date), 'MMM d')} – {format(new Date(trip.end_date), 'MMM d, yyyy')}
                          </span>
                          <span>{formatCost(trip.total_cost, trip.currency)}</span>
                          <span>{trip.total_carbon_kg} kg CO₂</span>
                        </div>
                      </div>
                      <Badge className={`${getGreenScoreColor(trip.green_score)} border-0 text-xs`}>
                        {trip.green_score}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="opacity-0 group-hover:opacity-100 hover:text-destructive flex-shrink-0"
                        onClick={(e) => handleDelete(e, trip.id)}
                        aria-label={`Delete trip to ${trip.destination}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                      <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
