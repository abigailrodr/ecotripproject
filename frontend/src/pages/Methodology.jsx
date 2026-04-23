// Public methodology page: loads factor metadata from GET /emissions/factors for transparency.
// Renders static sections plus live rows from the DB (admin-editable factors).
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, BookOpenCheck, Database, Calculator, Award, ExternalLink } from 'lucide-react';
import api from '../services/api';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';
import { Badge } from '../components/ui/badge';

const SECTION_ICONS = {
  transport: '🚆',
  accommodation: '🏨',
  activity: '🎟️',
};

export default function Methodology() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get('/emissions/factors').then(({ data: d }) => setData(d)).catch(() => setData({ db_factors: [] }));
  }, []);

  const grouped = (data?.db_factors || []).reduce((acc, f) => {
    (acc[f.category] = acc[f.category] || []).push(f);
    return acc;
  }, {});

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <Link to="/">
        <Button variant="ghost" size="sm" className="gap-1 mb-4 -ml-2">
          <ChevronLeft className="w-4 h-4" /> Back
        </Button>
      </Link>

      <div className="flex items-start gap-4 mb-8">
        <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center flex-shrink-0">
          <BookOpenCheck className="w-7 h-7 text-primary" />
        </div>
        <div>
          <h1 className="font-serif text-4xl font-bold tracking-tight">How EcoTrip calculates carbon</h1>
          <p className="text-muted-foreground mt-2 max-w-2xl">
            Every number EcoTrip shows is derived from government-published emission factors (UK DEFRA /
            BEIS) and benchmarks from recognised sustainability research (Hot or Cool Institute). This page
            documents the entire model so it can be audited, reproduced, and challenged.
          </p>
        </div>
      </div>

      {/* How explicit user selections vs defaults feed the carbon engine */}
      <Card className="mb-6 border-border/50 shadow-soft bg-primary/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="w-5 h-5 text-primary" /> Decision-support model (v3)
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm space-y-2 text-muted-foreground">
          <p>
            EcoTrip never silently assumes <em>how</em> you will get to your destination or <em>where</em> you will stay. After the AI generates an itinerary it presents 3–5 transport options and 4–6 hotels, each with an estimated CO₂ figure computed by this same engine.
          </p>
          <p>
            The carbon total you see at the top of each trip uses this resolution order:
          </p>
          <ul className="list-disc list-inside text-foreground/80 space-y-1 text-xs">
            <li><strong>Main journey:</strong> your selected transport option ▸ mode inferred from origin↔destination distance (short &lt;400&nbsp;km → rail, medium → rail/bus, long → flight).</li>
            <li><strong>Accommodation:</strong> your selected hotel ▸ <code>hotel_standard</code> default if no selection has been made.</li>
            <li><strong>Activities &amp; local transport:</strong> always taken directly from the editable itinerary.</li>
          </ul>
          <p className="text-xs">
            The figure at the top of the trip page recomputes the moment you press <em>Select this</em> on a hotel or transport card, so there is no hidden "trust me" step between the user's choice and the total.
          </p>
        </CardContent>
      </Card>

      {/* Formulae */}
      <Card className="mb-6 border-border/50 shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Calculator className="w-5 h-5 text-primary" /> The model</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="font-mono bg-secondary/40 rounded-lg p-3">
            total = main_journey + local_transport + accommodation + activities
          </p>
          <ul className="space-y-2 text-muted-foreground">
            <li><span className="text-foreground font-medium">main_journey</span> = haversine(origin, destination) × 2 × mode_factor × group_size</li>
            <li><span className="text-foreground font-medium">local_transport</span> = Σ haversine(prev_act, this_act) × mode_factor × group_size</li>
            <li><span className="text-foreground font-medium">accommodation</span> = nights × type_factor × ⌈group_size / room_capacity⌉</li>
            <li><span className="text-foreground font-medium">activities</span> = Σ base_factor × √(duration_h / 2) × group_size</li>
          </ul>
          <div className="rounded-lg border border-border/50 p-3 mt-3 bg-secondary/20">
            <p className="font-medium mb-1">Green Score (0–100)</p>
            <p className="text-xs text-muted-foreground mb-2">
              Piecewise-linear between three citable anchors:
            </p>
            <ul className="text-xs font-mono bg-background rounded p-2 space-y-1">
              <li>pppd ≤ 6.6 kg (Paris-aligned)    → 100 → 80</li>
              <li>6.6 &lt; pppd ≤ 20 kg (UK tourism avg) → 80 → 50</li>
              <li>20 &lt; pppd ≤ 40 kg              → 50 → 0</li>
              <li>pppd &gt; 40 kg                   → 0</li>
            </ul>
            <p className="text-xs text-muted-foreground mt-2">
              Anchors: <strong>6.6 kg/day</strong> = Paris 1.5°C individual daily budget derived from a
              2.5&nbsp;tCO₂e/person/year target (
              <a
                href="https://hotorcool.org/1-5-degree-lifestyles-report/"
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                Hot or Cool Institute, <em>1.5-Degree Lifestyles</em>, 2022, §4.3
              </a>
              ). <strong>20 kg/day</strong> = representative per-person daily footprint for a European
              high-income leisure trip — rounded from the leisure + mobility sub-budgets in the same report
              (15–25 kg/day range) and cross-checked against the UK per-capita average of ~11 kg/day from
              the <a
                href="https://www.gov.uk/government/statistics/uk-greenhouse-gas-emissions-final-figures-2022"
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                DEFRA UK GHG Inventory (2022 figures)
              </a>
              , uplifted for holiday intensity. A car-heavy European city-break typically lands near 50; a
              rail-plus-hostel trip scores 70–90.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Sources */}
      <Card className="mb-6 border-border/50 shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Award className="w-5 h-5 text-primary" /> Data sources</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm">
            {(data?.sources || []).map((s, i) => {
              // Tolerate both the old string format and the new {label, url} shape.
              const label = typeof s === 'string' ? s : s.label;
              const url = typeof s === 'string' ? null : s.url;
              return (
                <li key={url || label || i} className="flex items-start gap-2">
                  <ExternalLink className="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                  {url ? (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary hover:underline"
                    >
                      {label}
                    </a>
                  ) : (
                    <span>{label}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {/* Factor tables */}
      <Card className="border-border/50 shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Database className="w-5 h-5 text-primary" /> Emission factor tables</CardTitle>
        </CardHeader>
        <CardContent>
          {!data ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
            </div>
          ) : (
            <div className="space-y-8">
              {Object.entries(grouped).map(([category, rows]) => (
                <div key={category}>
                  <h3 className="font-semibold text-lg mb-3 capitalize flex items-center gap-2">
                    <span>{SECTION_ICONS[category] || '•'}</span>
                    {category}
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-border/50">
                    <table className="w-full text-sm">
                      <thead className="bg-secondary/40 text-muted-foreground">
                        <tr>
                          <th className="text-left px-3 py-2 font-medium">Sub-category</th>
                          <th className="text-right px-3 py-2 font-medium">Factor</th>
                          <th className="text-left px-3 py-2 font-medium">Unit</th>
                          <th className="text-left px-3 py-2 font-medium">Description</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.id} className="border-t border-border/40 hover:bg-secondary/20">
                            <td className="px-3 py-2 font-mono text-xs">{r.sub_category}</td>
                            <td className="px-3 py-2 text-right font-medium tabular-nums">{Number(r.factor_kg_per_unit).toFixed(3)}</td>
                            <td className="px-3 py-2 text-xs text-muted-foreground">{r.unit}</td>
                            <td className="px-3 py-2 text-muted-foreground">{r.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {data?.benchmarks && (
            <div className="mt-8 grid sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-border/50 bg-secondary/20">
                <Badge variant="secondary">Benchmark</Badge>
                <p className="font-bold text-2xl mt-1">{data.benchmarks.paris_daily_budget_kg} kg / person / day</p>
                <p className="text-xs text-muted-foreground mt-1">Paris-aligned personal daily carbon budget (2030)</p>
              </div>
              <div className="p-4 rounded-xl border border-border/50 bg-secondary/20">
                <Badge variant="secondary">Benchmark</Badge>
                <p className="font-bold text-2xl mt-1">{data.benchmarks.uk_avg_daily_tourism_kg} kg / person / day</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Representative European high-income leisure-trip footprint (Hot or Cool Institute 2022, rounded)
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
