/**
 * ItineraryEditor — interactive editor for a saved trip.
 *
 * TripView owns the authoritative trip and passes a draft (deep-clone of
 * trip.itinerary.days) into this component via `days` + `onChangeDays`.
 * The in-browser mirror of the carbon engine (frontend/src/lib/carbonEngine)
 * recomputes the live banner on every mutation; Save posts to
 * /api/trips/:id/recalculate with persist=true so the backend engine is the
 * final authority. Eco-swap chips reuse ecoAlternativesForLeg() so the
 * editor's numbers match the read-only swap cards in TripView.
 */

import React, { useMemo, useState } from 'react';
import {
  Pencil, Trash2, Plus, ArrowUp, ArrowDown, Save, X, Leaf, AlertCircle,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from './ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from './ui/dialog';
import { Badge } from './ui/badge';
import { TRANSPORT_MODES, ACTIVITY_TYPES, ecoAlternativesForLeg, haversineKm } from '../lib/carbonEngine';
import { useEmissionFactors } from '../hooks/useEmissionFactors';
import { formatCost } from '../lib/utils';

function emptyActivity(time = '12:00') {
  return {
    id: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    time,
    place_name: '',
    title: '',
    place_details: '',
    description: '',
    place_address: '',
    location: '',
    latitude: null,
    longitude: null,
    geo_coordinates: { latitude: null, longitude: null },
    duration_hours: 1.5,
    estimated_cost: 0,
    ticket_pricing: '',
    type: 'outdoor_activity',
    transport_mode: 'walking',
    transport_distance_km: 0,
    carbon_kg: 0,
  };
}

export default function ItineraryEditor({ trip, draftDays, onChangeDays, onCancel, onSave, saving }) {
  const [editing, setEditing] = useState(null); // { dayIdx, actIdx } | { dayIdx, actIdx: null } for new
  const factors = useEmissionFactors();

  const updateActivity = (dayIdx, actIdx, patch) => {
    const next = draftDays.map((d, i) => {
      if (i !== dayIdx) return d;
      const acts = d.activities.map((a, j) => (j === actIdx ? { ...a, ...patch } : a));
      return { ...d, activities: acts };
    });
    onChangeDays(next);
  };

  const moveActivity = (dayIdx, actIdx, dir) => {
    const day = draftDays[dayIdx];
    const target = actIdx + dir;
    if (target < 0 || target >= day.activities.length) return;
    const acts = [...day.activities];
    [acts[actIdx], acts[target]] = [acts[target], acts[actIdx]];
    const next = draftDays.map((d, i) => (i === dayIdx ? { ...d, activities: acts } : d));
    onChangeDays(next);
  };

  const deleteActivity = (dayIdx, actIdx) => {
    const next = draftDays.map((d, i) => {
      if (i !== dayIdx) return d;
      return { ...d, activities: d.activities.filter((_, j) => j !== actIdx) };
    });
    onChangeDays(next);
  };

  const addActivity = (dayIdx) => {
    const day = draftDays[dayIdx];
    const lastTime = day.activities.at(-1)?.time || '09:00';
    const [h, m] = lastTime.split(':').map(Number);
    const nextH = Math.min(22, (h || 9) + 2);
    const newAct = emptyActivity(`${String(nextH).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`);
    const next = draftDays.map((d, i) =>
      i === dayIdx ? { ...d, activities: [...d.activities, newAct] } : d,
    );
    onChangeDays(next);
    setEditing({ dayIdx, actIdx: next[dayIdx].activities.length - 1 });
  };

  const editingActivity = useMemo(() => {
    if (!editing) return null;
    return draftDays[editing.dayIdx]?.activities[editing.actIdx] || null;
  }, [editing, draftDays]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3 items-center justify-between p-4 rounded-xl border-2 border-dashed border-primary/40 bg-primary/5">
        <div className="flex items-center gap-2 text-sm">
          <Pencil className="w-4 h-4 text-primary" />
          <span className="font-medium">Edit mode</span>
          <span className="text-muted-foreground">— rearrange, edit, or add activities. Carbon updates live.</span>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="rounded-full gap-1" onClick={onCancel}>
            <X className="w-4 h-4" /> Discard
          </Button>
          <Button size="sm" className="rounded-full gap-1" onClick={onSave} disabled={saving}>
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </div>

      {draftDays.map((day, dayIdx) => (
        <Card key={day.day || dayIdx} className="border-border/50 shadow-soft">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-sm font-bold">
                  {day.day || dayIdx + 1}
                </div>
                <div>
                  <CardTitle className="text-lg">Day {day.day || dayIdx + 1}</CardTitle>
                  <p className="text-sm text-muted-foreground">{day.date} — {day.theme}</p>
                </div>
              </div>
              <Button variant="outline" size="sm" className="rounded-full gap-1" onClick={() => addActivity(dayIdx)}>
                <Plus className="w-4 h-4" /> Add activity
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {day.activities.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-6">
                No activities yet — click <span className="font-medium">Add activity</span>.
              </p>
            )}
            {day.activities.map((act, actIdx) => {
              const prev = actIdx > 0 ? day.activities[actIdx - 1] : null;
              let legKm = act.transport_distance_km || 0;
              if (prev && prev.latitude != null && act.latitude != null) {
                legKm = haversineKm(prev.latitude, prev.longitude, act.latitude, act.longitude);
              }
              const swaps = ecoAlternativesForLeg(act.transport_mode || 'walking', legKm, trip.group_size || 1, factors);
              return (
                <div key={act.id} className="p-3 rounded-xl border border-border/50 bg-background flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveActivity(dayIdx, actIdx, -1)} disabled={actIdx === 0} aria-label="Move activity earlier">
                      <ArrowUp className="w-4 h-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveActivity(dayIdx, actIdx, 1)} disabled={actIdx === day.activities.length - 1} aria-label="Move activity later">
                      <ArrowDown className="w-4 h-4" />
                    </Button>
                  </div>
                  <span className="text-xs font-mono text-muted-foreground w-12">{act.time}</span>
                  <div className="flex-1 min-w-[180px]">
                    <p className="text-sm font-medium truncate">{act.place_name || act.title || 'Untitled'}</p>
                    <div className="flex flex-wrap gap-2 mt-1 text-xs text-muted-foreground">
                      <Badge variant="secondary" className="text-xs">{act.type}</Badge>
                      <Badge variant="secondary" className="text-xs">{act.transport_mode}</Badge>
                      <span>{act.duration_hours}h</span>
                      <span>{formatCost(act.estimated_cost, trip.currency)}</span>
                      {legKm > 0 && <span>{legKm.toFixed(1)} km from previous</span>}
                    </div>
                    {swaps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateActivity(dayIdx, actIdx, { transport_mode: swaps[0].mode })}
                        className="mt-2 inline-flex items-center gap-1 text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-1 hover:bg-green-100 transition-colors"
                        title={`Switch to ${swaps[0].mode} for this leg`}
                      >
                        <Leaf className="w-3 h-3" /> Swap to {swaps[0].mode} → save {swaps[0].savings_kg.toFixed(2)} kg
                      </button>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditing({ dayIdx, actIdx })} aria-label="Edit activity">
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-destructive" onClick={() => deleteActivity(dayIdx, actIdx)} aria-label="Delete activity">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ))}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit activity</DialogTitle>
          </DialogHeader>
          {editingActivity && (
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <Label>Place name</Label>
                <Input
                  className="mt-1"
                  value={editingActivity.place_name || editingActivity.title || ''}
                  onChange={(e) => updateActivity(editing.dayIdx, editing.actIdx, {
                    place_name: e.target.value, title: e.target.value,
                  })}
                />
              </div>
              <div className="col-span-2">
                <Label>Description</Label>
                <Input
                  className="mt-1"
                  value={editingActivity.place_details || editingActivity.description || ''}
                  onChange={(e) => updateActivity(editing.dayIdx, editing.actIdx, {
                    place_details: e.target.value, description: e.target.value,
                  })}
                />
              </div>
              <div>
                <Label>Time</Label>
                <Input
                  className="mt-1"
                  type="time"
                  value={editingActivity.time}
                  onChange={(e) => updateActivity(editing.dayIdx, editing.actIdx, { time: e.target.value })}
                />
              </div>
              <div>
                <Label>Duration (hours)</Label>
                <Input
                  className="mt-1"
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={editingActivity.duration_hours}
                  onChange={(e) => updateActivity(editing.dayIdx, editing.actIdx, { duration_hours: parseFloat(e.target.value) || 0 })}
                />
              </div>
              <div>
                <Label>Type</Label>
                <Select
                  value={editingActivity.type}
                  onValueChange={(v) => updateActivity(editing.dayIdx, editing.actIdx, { type: v })}
                >
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ACTIVITY_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Transport mode (to get there)</Label>
                <Select
                  value={editingActivity.transport_mode}
                  onValueChange={(v) => updateActivity(editing.dayIdx, editing.actIdx, { transport_mode: v })}
                >
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TRANSPORT_MODES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Estimated cost ({trip.currency || 'GBP'})</Label>
                <Input
                  className="mt-1"
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingActivity.estimated_cost ?? 0}
                  onChange={(e) => updateActivity(editing.dayIdx, editing.actIdx, {
                    estimated_cost: parseFloat(e.target.value) || 0,
                    ticket_pricing: e.target.value ? `${trip.currency === 'GBP' ? '£' : trip.currency === 'EUR' ? '€' : '$'}${e.target.value}` : 'Free',
                  })}
                />
              </div>
              <div>
                <Label>Distance from previous (km, optional)</Label>
                <Input
                  className="mt-1"
                  type="number"
                  step="0.1"
                  min="0"
                  value={editingActivity.transport_distance_km ?? 0}
                  onChange={(e) => updateActivity(editing.dayIdx, editing.actIdx, { transport_distance_km: parseFloat(e.target.value) || 0 })}
                />
              </div>
              <div className="col-span-2">
                <Label>Address</Label>
                <Input
                  className="mt-1"
                  value={editingActivity.place_address || editingActivity.location || ''}
                  onChange={(e) => updateActivity(editing.dayIdx, editing.actIdx, {
                    place_address: e.target.value, location: e.target.value,
                  })}
                />
              </div>
              <div>
                <Label>Latitude</Label>
                <Input
                  className="mt-1"
                  type="number"
                  step="0.0001"
                  value={editingActivity.latitude ?? ''}
                  onChange={(e) => {
                    const v = e.target.value === '' ? null : parseFloat(e.target.value);
                    updateActivity(editing.dayIdx, editing.actIdx, {
                      latitude: v, geo_coordinates: { ...editingActivity.geo_coordinates, latitude: v },
                    });
                  }}
                />
              </div>
              <div>
                <Label>Longitude</Label>
                <Input
                  className="mt-1"
                  type="number"
                  step="0.0001"
                  value={editingActivity.longitude ?? ''}
                  onChange={(e) => {
                    const v = e.target.value === '' ? null : parseFloat(e.target.value);
                    updateActivity(editing.dayIdx, editing.actIdx, {
                      longitude: v, geo_coordinates: { ...editingActivity.geo_coordinates, longitude: v },
                    });
                  }}
                />
              </div>
              {(!editingActivity.latitude || !editingActivity.longitude) && (
                <div className="col-span-2 flex items-start gap-2 p-2 rounded-lg bg-amber-50 text-xs text-amber-700">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>Without coordinates, the leg distance falls back to the manual km value above.</span>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setEditing(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
