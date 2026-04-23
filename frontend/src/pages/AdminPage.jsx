// Admin-only: tabs for user list (enable/disable) and editable emission factors + audit trail.
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import {
  Shield, Users as UsersIcon, Gauge, Search, CheckCircle2, XCircle,
  Save, RefreshCcw, Leaf,
} from 'lucide-react';
import api from '../services/api';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';
import { Badge } from '../components/ui/badge';
import { Skeleton } from '../components/ui/skeleton';

export default function AdminPage() {
  // 'users' | 'factors' — each tab renders a self-contained panel below.
  const [tab, setTab] = useState('users');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
          <Shield className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h1 className="font-serif text-3xl font-bold text-foreground">Admin</h1>
          <p className="text-sm text-muted-foreground">
            Manage users and emission factor datasets. Every change is written to an
            audit log (who, what, when, IP).
          </p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="users" className="gap-2">
            <UsersIcon className="w-4 h-4" /> Users
          </TabsTrigger>
          <TabsTrigger value="factors" className="gap-2">
            <Gauge className="w-4 h-4" /> Emission factors
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="mt-4">
          <UsersPanel />
        </TabsContent>
        <TabsContent value="factors" className="mt-4">
          <FactorsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ------------------------------ Users ------------------------------ */

function UsersPanel() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [toggling, setToggling] = useState(null);

  // GET /admin/users — soft-delete is is_active flip via PUT /admin/users/:id
  const fetchUsers = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/users');
      setUsers(data.users || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchUsers(); }, []);

  // Instant search on the client (dataset is modest).
  const filtered = useMemo(() => {
    if (!q.trim()) return users;
    const s = q.toLowerCase();
    return users.filter(
      (u) => u.name?.toLowerCase().includes(s) || u.email?.toLowerCase().includes(s),
    );
  }, [users, q]);

  const toggleActive = async (u) => {
    setToggling(u.id);
    try {
      const { data } = await api.put(`/admin/users/${u.id}`, { is_active: !u.is_active });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, ...data.user } : x)));
      toast.success(`${data.user.name} ${data.user.is_active ? 'reactivated' : 'deactivated'}`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update user');
    } finally {
      setToggling(null);
    }
  };

  return (
    <Card className="border-border/50 shadow-soft">
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="text-lg">Users</CardTitle>
            <p className="text-sm text-muted-foreground">
              {users.length} total · {users.filter((u) => u.is_active).length} active
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search name or email"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="pl-9 w-64"
              />
            </div>
            <Button variant="outline" size="icon" onClick={fetchUsers} title="Refresh" aria-label="Refresh users">
              <RefreshCcw className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 text-sm text-muted-foreground">No users match that search.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">Role</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Joined</th>
                  <th className="py-2 pr-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => (
                  <tr key={u.id} className="border-b border-border/50 hover:bg-secondary/30">
                    <td className="py-3 pr-4 font-medium">{u.name}</td>
                    <td className="py-3 pr-4 text-muted-foreground">{u.email}</td>
                    <td className="py-3 pr-4">
                      <Badge variant={u.role === 'admin' ? 'default' : 'secondary'} className="text-xs">
                        {u.role}
                      </Badge>
                    </td>
                    <td className="py-3 pr-4">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1 text-xs text-green-700 dark:text-green-400">
                          <CheckCircle2 className="w-3 h-3" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-red-600">
                          <XCircle className="w-3 h-3" /> Disabled
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-muted-foreground text-xs">
                      {u.created_at ? format(new Date(u.created_at), 'PP') : '—'}
                    </td>
                    <td className="py-3 pr-4 text-right">
                      <Button
                        size="sm"
                        variant={u.is_active ? 'outline' : 'default'}
                        className="rounded-full"
                        disabled={toggling === u.id || u.role === 'admin'}
                        onClick={() => toggleActive(u)}
                        title={u.role === 'admin' ? 'Cannot disable admin accounts here' : undefined}
                      >
                        {u.is_active ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* --------------------------- Emission factors --------------------------- */

function FactorsPanel() {
  const [factors, setFactors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits] = useState({});   // { [id]: { factor_kg_per_unit, description } }
  const [saving, setSaving] = useState(null);

  const fetchFactors = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/emission-factors');
      setFactors(data.emission_factors || []);
      setEdits({});
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load emission factors');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchFactors(); }, []);

  const grouped = useMemo(() => {
    const g = {};
    for (const f of factors) {
      g[f.category] = g[f.category] || [];
      g[f.category].push(f);
    }
    return g;
  }, [factors]);

  const isDirty = (f) => {
    const e = edits[f.id];
    if (!e) return false;
    const currentFactor = Number(f.factor_kg_per_unit);
    const newFactor = e.factor_kg_per_unit != null ? Number(e.factor_kg_per_unit) : currentFactor;
    const newDesc = e.description != null ? e.description : f.description;
    return newFactor !== currentFactor || newDesc !== f.description;
  };

  const setEdit = (id, patch) => setEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  // PATCH-style: only non-empty edits go to PUT /admin/emission-factors/:id
  const save = async (f) => {
    const e = edits[f.id] || {};
    const payload = {};
    if (e.factor_kg_per_unit != null) payload.factor_kg_per_unit = parseFloat(e.factor_kg_per_unit);
    if (e.description != null) payload.description = e.description;
    if (Object.keys(payload).length === 0) return;

    if (payload.factor_kg_per_unit != null && (!Number.isFinite(payload.factor_kg_per_unit) || payload.factor_kg_per_unit < 0)) {
      toast.error('Factor must be a non-negative number');
      return;
    }

    setSaving(f.id);
    try {
      const { data } = await api.put(`/admin/emission-factors/${f.id}`, payload);
      setFactors((prev) => prev.map((x) => (x.id === f.id ? data.emission_factor : x)));
      setEdits((prev) => { const { [f.id]: _, ...rest } = prev; return rest; });
      toast.success(`${data.emission_factor.sub_category} updated`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update factor');
    } finally {
      setSaving(null);
    }
  };

  return (
    <Card className="border-border/50 shadow-soft">
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="text-lg">Emission factor dataset</CardTitle>
            <p className="text-sm text-muted-foreground">
              Values in kg CO₂e per unit. Seed data cites DEFRA/DESNZ conversion factors (annual publication; currently 2025 on gov.uk). Overrides here take precedence for all new trip calculations.
            </p>
          </div>
          <Button variant="outline" size="icon" onClick={fetchFactors} title="Refresh" aria-label="Refresh emission factors">
            <RefreshCcw className="w-4 h-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : (
          Object.entries(grouped).map(([category, rows]) => (
            <div key={category}>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-2 flex items-center gap-2">
                <Leaf className="w-4 h-4 text-primary" />
                {category}
                <span className="text-xs font-normal">({rows.length})</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="py-2 pr-4">Sub-category</th>
                      <th className="py-2 pr-4 w-40">Factor (kg CO₂e)</th>
                      <th className="py-2 pr-4">Unit</th>
                      <th className="py-2 pr-4">Description</th>
                      <th className="py-2 pr-4 text-right w-24">Save</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((f) => {
                      const e = edits[f.id] || {};
                      const factorVal = e.factor_kg_per_unit != null ? e.factor_kg_per_unit : f.factor_kg_per_unit;
                      const descVal = e.description != null ? e.description : (f.description || '');
                      const dirty = isDirty(f);
                      return (
                        <tr key={f.id} className="border-b border-border/50">
                          <td className="py-2 pr-4 font-mono text-xs">{f.sub_category}</td>
                          <td className="py-2 pr-4">
                            <Input
                              type="number"
                              step="0.001"
                              min="0"
                              value={factorVal}
                              onChange={(ev) => setEdit(f.id, { factor_kg_per_unit: ev.target.value })}
                              className="h-8"
                            />
                          </td>
                          <td className="py-2 pr-4 text-xs text-muted-foreground">{f.unit}</td>
                          <td className="py-2 pr-4">
                            <Input
                              value={descVal}
                              onChange={(ev) => setEdit(f.id, { description: ev.target.value })}
                              className="h-8"
                            />
                          </td>
                          <td className="py-2 pr-4 text-right">
                            <Button
                              size="sm"
                              variant={dirty ? 'default' : 'outline'}
                              className="rounded-full gap-1 h-8"
                              disabled={!dirty || saving === f.id}
                              onClick={() => save(f)}
                            >
                              <Save className="w-3 h-3" /> {saving === f.id ? '…' : 'Save'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
