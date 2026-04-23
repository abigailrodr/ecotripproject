// Logged-in analytics: charts from /stats/dashboard plus per-trip list from /trips.
import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import {
  MapPin, Cloud, DollarSign, Leaf, Train, Building, Footprints,
} from 'lucide-react';
import {
  PieChart, Pie, Cell, ResponsiveContainer, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend, LineChart, Line,
} from 'recharts';
import api from '../services/api';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { Skeleton } from '../components/ui/skeleton';
import { formatCost } from '../lib/utils';

// Donut slice colours (reused cyclically if a fourth category appears).
const PIE_COLORS = ['#3B82F6', '#8B5CF6', '#10B981'];

// Recharts pie label: draw the percentage on the ring at the slice midpoint.
const renderPieLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent }) => {
  if (!percent) return null;
  const RAD = Math.PI / 180;
  const r = innerRadius + (outerRadius - innerRadius) * 0.5;
  const x = cx + r * Math.cos(-midAngle * RAD);
  const y = cy + r * Math.sin(-midAngle * RAD);
  return (
    <text
      x={x}
      y={y}
      fill="#fff"
      textAnchor="middle"
      dominantBaseline="central"
      style={{ fontSize: 12, fontWeight: 600 }}
    >
      {`${(percent * 100).toFixed(0)}%`}
    </text>
  );
};

// Static tips under the charts (not from the API).
const ECO_TIPS = [
  { icon: Train, title: 'Choose trains over flights', desc: 'Rail travel produces up to 90% less CO₂ than flying for the same distance.' },
  { icon: Building, title: 'Stay at eco-certified lodges', desc: 'Eco-lodges produce 76% less emissions than luxury hotels per night.' },
  { icon: Footprints, title: 'Walk and cycle', desc: 'Zero-emission transport that lets you discover hidden gems off the beaten path.' },
];

export default function Analytics() {
  const [stats, setStats] = useState(null);
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // One parallel fetch: dashboard aggregates + all trips for per-trip charts.
    const fetchData = async () => {
      try {
        const [statsRes, tripsRes] = await Promise.all([
          api.get('/stats/dashboard'),
          api.get('/trips'),
        ]);
        setStats(statsRes.data);
        setTrips(tripsRes.data.trips);
      } catch {
        toast.error('Failed to load analytics');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <div className="grid grid-cols-2 gap-6">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  if (!stats || trips.length === 0) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="font-serif text-3xl md:text-4xl font-bold text-foreground tracking-tight mb-2">
          Analytics Dashboard
        </h1>
        <div className="text-center py-20">
          <div className="w-20 h-20 rounded-full bg-muted mx-auto flex items-center justify-center mb-4">
            <Cloud className="w-10 h-10 text-muted-foreground" />
          </div>
          <p className="text-lg text-muted-foreground mb-2">No analytics yet</p>
          <p className="text-sm text-muted-foreground">Generate your first trip to see sustainability insights</p>
        </div>
      </div>
    );
  }

  // Pie slices: prefer explicit local_transport; else derive from legacy transport − main_journey.
  const cb = stats.carbon_breakdown || { main_journey: 0, local_transport: 0, transport: 0, accommodation: 0, activities: 0 };
  const _main = cb.main_journey || 0;
  const _local = cb.local_transport != null ? cb.local_transport : Math.max(0, (cb.transport || 0) - _main);
  const pieData = [
    { name: 'Main Journey', value: parseFloat(_main.toFixed(1)) || 0 },
    { name: 'Local Transport', value: parseFloat(_local.toFixed(1)) || 0 },
    { name: 'Accommodation', value: parseFloat((cb.accommodation || 0).toFixed(1)) || 0 },
    { name: 'Activities', value: parseFloat((cb.activities || 0).toFixed(1)) || 0 },
  ].filter((d) => d.value > 0);

  // Bar chart rows: short X labels so the axis stays readable.
  const barData = trips.map((t) => ({
    name: t.destination.length > 12 ? t.destination.slice(0, 12) + '…' : t.destination,
    Carbon: parseFloat(t.total_carbon_kg) || 0,
    Cost: parseFloat(t.total_cost) || 0,
  }));

  // Green score line: reverse so chronological order reads left → right.
  const lineData = trips.map((t, i) => ({
    trip: `Trip ${i + 1}`,
    score: t.green_score,
  })).reverse();

  const summaryCards = [
    { label: 'Total Trips', value: stats.total_trips, icon: MapPin, color: 'text-primary', bg: 'bg-primary/10' },
    { label: 'Total Carbon', value: `${stats.total_carbon_kg.toFixed(1)} kg`, icon: Cloud, color: 'text-red-500', bg: 'bg-red-100' },
    { label: 'Total Spent', value: formatCost(stats.total_spent), icon: DollarSign, color: 'text-accent', bg: 'bg-accent/10' },
    { label: 'Avg Green Score', value: stats.avg_green_score, icon: Leaf, color: 'text-green-600', bg: 'bg-green-100' },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-8">
        <h1 className="font-serif text-3xl md:text-4xl font-bold text-foreground tracking-tight">
          Analytics Dashboard
        </h1>
        <p className="text-muted-foreground mt-1">Track your sustainable travel impact</p>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {summaryCards.map((s) => (
          <Card key={s.label} className="border-border/50 shadow-soft">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`w-10 h-10 rounded-full ${s.bg} flex items-center justify-center flex-shrink-0`}>
                <s.icon className={`w-5 h-5 ${s.color}`} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className="text-xl font-bold">{s.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-2 gap-6 mb-8">
        {/* Pie */}
        <Card className="border-border/50 shadow-soft">
          <CardHeader>
            <CardTitle className="text-lg">Carbon Breakdown</CardTitle>
          </CardHeader>
          <CardContent>
            {pieData.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart margin={{ top: 10, right: 10, bottom: 10, left: 10 }}>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius="45%"
                      outerRadius="75%"
                      paddingAngle={3}
                      dataKey="value"
                      labelLine={false}
                      label={renderPieLabel}
                    >
                      {pieData.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value, name) => [`${value} kg`, name]} />
                    <Legend verticalAlign="bottom" height={28} iconType="circle" />
                  </PieChart>
                </ResponsiveContainer>
                <div className="grid grid-cols-3 gap-3 mt-4">
                  {pieData.map((d, i) => (
                    <div key={d.name} className="text-center p-3 rounded-xl bg-secondary/30">
                      <div className="w-3 h-3 rounded-full mx-auto mb-1" style={{ background: PIE_COLORS[i] }} />
                      <p className="text-xs text-muted-foreground">{d.name}</p>
                      <p className="font-semibold text-sm">{d.value} kg</p>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-center text-muted-foreground py-8">No carbon data yet</p>
            )}
          </CardContent>
        </Card>

        {/* Bar */}
        <Card className="border-border/50 shadow-soft">
          <CardHeader>
            <CardTitle className="text-lg">Trip Comparison</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={barData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(150 16% 82%)" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '0.75rem',
                    border: '1px solid hsl(150 16% 82%)',
                    boxShadow: '0 4px 20px rgba(0,0,0,0.1)',
                  }}
                />
                <Legend />
                <Bar dataKey="Carbon" fill="#2E5C55" radius={[4, 4, 0, 0]} name="Carbon (kg)" />
                <Bar dataKey="Cost" fill="#D97C56" radius={[4, 4, 0, 0]} name="Cost" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Green Score Trend */}
      {lineData.length > 1 && (
        <Card className="border-border/50 shadow-soft mb-8">
          <CardHeader>
            <CardTitle className="text-lg">Green Score Trend</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={lineData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(150 16% 82%)" />
                <XAxis dataKey="trip" tick={{ fontSize: 12 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="score"
                  stroke="#10B981"
                  strokeWidth={3}
                  dot={{ r: 6, fill: '#10B981' }}
                  name="Green Score"
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* Eco Tips */}
      <div>
        <h2 className="font-serif text-xl font-bold text-foreground mb-4">Eco Tips</h2>
        <div className="grid md:grid-cols-3 gap-4">
          {ECO_TIPS.map((tip) => (
            <div key={tip.title} className="p-4 rounded-xl bg-green-50 border border-green-200">
              <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center mb-3">
                <tip.icon className="w-5 h-5 text-green-600" />
              </div>
              <h3 className="font-semibold text-sm text-green-800 mb-1">{tip.title}</h3>
              <p className="text-xs text-green-700">{tip.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
