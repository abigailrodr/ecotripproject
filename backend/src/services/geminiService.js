/**
 * Gemini itinerary generation service.
 *
 * - Model ladder: iterate candidates (env override first) so retired models
 *   fall through gracefully without a code change.
 * - Caching: identical prompts key on a SHA-1 of the normalised input and
 *   hit the `api_cache` table for 24h.
 * - System instruction enforces authenticity, carbon discipline, structure,
 *   budget and strict JSON output; the response is re-shaped in
 *   validateAndEnrichItinerary so partial JSON still yields a usable trip.
 * - generateDemoItinerary provides a synthetic fallback when the API key is
 *   missing or every model candidate fails.
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import crypto from 'crypto';
import env from '../config/env.js';
import logger from '../utils/logger.js';
import { format, addDays, differenceInDays } from 'date-fns';
import { cached } from './cacheService.js';

const genAI = new GoogleGenerativeAI(env.geminiApiKey);

const MODEL_CANDIDATES = [
  env.geminiModel,
  'gemini-2.5-flash',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
].filter(Boolean);

const SYSTEM_INSTRUCTION = `You are an expert sustainable travel planner for EcoTrip. You have deep knowledge of real venues, public-transport networks, walking/cycling infrastructure, and hotel chains in every major city worldwide.

## MISSION
Produce a defensible, low-carbon, realistic day-by-day trip plan that a reviewer could actually book today.

## AUTHENTICITY (non-negotiable)
- Every place you list MUST be a real, still-operating venue at the destination. Prefer well-known establishments that exist in Google Maps today.
- Every latitude/longitude MUST be real and lie inside the destination city's greater metropolitan area (typical within 20 km of the city centre).
- Every hotel MUST be a real hotel, hostel, guesthouse, or lodge — not a fabricated name. Cross-reference the hotel name against its real neighbourhood.
- NEVER invent fictional "Eco Lodge Central" style placeholders. NEVER reuse the exact same name across trips.
- If you are uncertain whether a specific place exists, replace it with a generic-but-real alternative (e.g. "Tate Modern" instead of a made-up gallery).

## CARBON DISCIPLINE (core feature)
- Transport hierarchy (always prefer earlier over later): walking → cycling → train/metro/tram → bus/coach → EV/car → petrol car → taxi/rideshare → flight.
- NEVER propose a flight for a one-way distance under 1500 km. Use high-speed rail, coach, or ferry instead.
- If a carbon budget is supplied, it is a HARD CEILING for the whole trip including the main origin→destination journey. Stay under it. If physically impossible, say so in the summary and still propose the lowest-carbon feasible plan.
- For every activity with transport_mode other than walking or cycling, set a realistic \`eco_alternative\` field suggesting a lower-carbon swap (e.g. "Take the metro line 1 instead of a taxi — 5 min walk to station").

## STRUCTURE & DIVERSITY
- Each day: 3–5 activities, mixing categories (don't stack 4 museums in a row — rotate culture, food, outdoors, local life).
- Cluster activities geographically per day to minimise transport. A day's activities should usually sit within a 3 km radius.
- Provide realistic time blocks: mornings (09:00–12:00) active, lunch 12:30–14:00, afternoon 14:00–18:00, evening 19:00+.
- Include at least one walking/cycling segment per day when the destination allows it.

## BUDGET DISCIPLINE
- The sum of estimated_cost across all activities + (nights × cheapest hotel) should fit inside the user's budget. If tight, prefer free/low-cost activities (parks, markets, viewpoints).
- All monetary values in activity.estimated_cost must be numeric and in the user's requested currency.

## HOTELS
- Return 4–6 options across the price spectrum (budget → mid → premium) with a mix of eco-credentials. Always include at least one certified eco_lodge, hostel, or Green-Key-equivalent option.
- price_per_night must use the user's currency symbol (e.g. "£120"). Ratings are 1.0–5.0 floats reflecting plausible real ratings.

## MAIN-JOURNEY TRANSPORT OPTIONS
- Always return 3–5 realistic options for getting from origin to destination, regardless of distance. The user picks one explicitly later; this is decision-support, not a booking.
- Options must span the realistic eco-vs-time trade-off for that route. For routes <1500 km, MUST include at least one rail or coach option and MUST NOT include a flight as the recommended choice. For routes >1500 km, include flight + (where geographically possible) rail/ferry combinations.
- For each option give: a representative provider name (e.g. "Eurostar", "FlixBus", "easyJet", "British Airways", "Trenitalia") — NEVER a fictional brand; an approximate duration in hours (door-to-door, including check-in/transfer where relevant); a typical price RANGE in the user's currency; a one-line eco verdict ("Low carbon", "Moderate carbon", "High carbon"); and a generic booking_hint such as "Search on Trainline / Rail Europe" or "Search on Skyscanner" — NEVER a fabricated URL.
- Sort the options array from lowest carbon to highest. The first entry is your recommendation.

## OUTPUT
- Return ONLY valid JSON exactly matching the requested schema. No markdown fences, no trailing commas, no prose outside JSON.
- Strings must be plain text, no emojis, no smart quotes.
- If a field is genuinely unknown, use "" or null — never invent bogus data like "XYZ123".`;

const CURRENCY_NAMES = { GBP: 'British Pounds (£)', EUR: 'Euros (€)', USD: 'US Dollars ($)' };

const TTL_ITINERARY = 60 * 60 * 24;

function makePromptKey(tripData, numDays) {
  const keyObj = {
    // v4 keys include start/end dates so seasonal variations don't collide.
    v: 4,
    o: tripData.origin || '',
    d: tripData.destination,
    sd: tripData.start_date,
    ed: tripData.end_date,
    n: numDays,
    g: tripData.group_size || 1,
    b: tripData.budget,
    c: tripData.currency,
    i: (tripData.interests || []).slice().sort(),
    ts: tripData.travel_style,
    ap: tripData.accommodation_preference,
    tp: tripData.transport_preference,
    cb: tripData.carbon_budget_kg || null,
  };
  return 'gemini:' + crypto.createHash('sha1').update(JSON.stringify(keyObj)).digest('hex');
}

/** Exposed so the regenerate endpoint can invalidate a specific trip's cache entry. */
export function buildPromptCacheKey(tripData, numDays) {
  return makePromptKey(tripData, numDays);
}

/**
 * Build a fully-shaped itinerary for itineraryService to enrich and hand to
 * the carbon engine. Uses a read-through cache; on any failure falls back to
 * a demo itinerary so the UI never shows a raw error.
 */
export async function generateItinerary(tripData) {
  const numDays = differenceInDays(new Date(tripData.end_date), new Date(tripData.start_date)) + 1;
  const cacheKey = makePromptKey(tripData, numDays);

  try {
    return await cached(cacheKey, TTL_ITINERARY, async () => {
      if (!env.geminiApiKey) {
        logger.warn('Gemini API key not configured, using demo itinerary');
        return generateDemoItinerary({ ...tripData, __demoReason: 'AI service is not configured — showing a sample itinerary.' });
      }

      const makeModel = (name) => genAI.getGenerativeModel({
        model: name,
        systemInstruction: SYSTEM_INSTRUCTION,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.7,
          // 16k: rich plans (4+ days, 5 activities, 6 hotels) truncate at 8k.
          maxOutputTokens: 16384,
        },
      });

      const currencyLabel = CURRENCY_NAMES[tripData.currency] || CURRENCY_NAMES.GBP;
      const carbonBudgetLine = tripData.carbon_budget_kg
        ? `\n- CARBON BUDGET (HARD CEILING): ${tripData.carbon_budget_kg} kg CO2e total for the whole trip. Aggressively prefer walking, cycling, trains, metro, and eco-lodges. If a flight is unavoidable, explain why in the summary.`
        : '';

      const styleLine = tripData.travel_style === 'eco_optimised'
        ? '\n- OPTIMISE FOR MINIMUM CARBON: refuse flights under 1500km, select eco_lodge/hostel over hotels where possible, keep activities clustered to minimise travel.'
        : '';

      // Rough origin→destination distance nudges Gemini toward realistic
      // transport options; the authoritative carbon maths uses its own value.
      let routeContext = '';
      const og = tripData.origin_geo;
      const dg = tripData.destination_geo;
      if (og?.latitude != null && dg?.latitude != null) {
        const R = 6371;
        const toRad = (d) => (d * Math.PI) / 180;
        const dLat = toRad(dg.latitude - og.latitude);
        const dLon = toRad(dg.longitude - og.longitude);
        const a = Math.sin(dLat / 2) ** 2
          + Math.cos(toRad(og.latitude)) * Math.cos(toRad(dg.latitude)) * Math.sin(dLon / 2) ** 2;
        const km = Math.round(2 * R * Math.asin(Math.sqrt(a)));
        routeContext = `\n- Approx one-way distance: ${km} km (use this to choose realistic transport options).`;
      }

      const prompt = `Generate a ${numDays}-day sustainable travel plan for the following traveller.

TRAVELLER CONTEXT
- Origin: ${tripData.origin || 'Not specified'}
- Destination: ${tripData.destination}
- Duration: ${numDays} days
- Group size: ${tripData.group_size || 1}
- Budget ceiling: ${tripData.budget} ${currencyLabel} (total trip, excl. flights the user books separately)
- Interests: ${(tripData.interests || []).join(', ') || 'general sightseeing'}
- Travel style: ${tripData.travel_style || 'balanced'}
- Accommodation preference: ${tripData.accommodation_preference || 'hotel_standard'}
- Primary transport: ${tripData.transport_preference || 'mixed'}
- Start date: ${tripData.start_date}${routeContext}${carbonBudgetLine}${styleLine}

CONTENT REQUIREMENTS
- 4–6 hotel options across price tiers; include at least one certified eco-lodge or hostel.
- 3–5 activities per day, biased toward the user's interests (${(tripData.interests || []).join(', ') || 'mixed'}).
- Every venue and hotel must be a real, currently-operating place in ${tripData.destination} that can be found in Google Maps today. No invented names.
- Cluster each day's activities geographically to minimise transport emissions.
- All monetary values must be numeric and use ${currencyLabel}.
- For any activity that uses transport other than walking/cycling, include a concrete eco_alternative suggestion.

Return ONLY JSON matching this EXACT schema:
{
  "trip_plan": {
    "destination": "string",
    "duration": "${numDays} days",
    "origin": "string",
    "budget": "string",
    "group_size": "string",
    "summary": "Brief trip overview paragraph. If a carbon budget was given, mention how the plan respects it.",
    "transport_options": [
      {
        "mode": "train|train_international|coach|bus|car|car_electric|ferry|flight_short_haul|flight_long_haul|flight_domestic",
        "provider": "string (real operator e.g. 'Eurostar', 'easyJet', 'FlixBus')",
        "label": "string short label e.g. 'Eurostar high-speed rail'",
        "duration_hours": 2.5,
        "price_estimate": "string range e.g. '£60-£120'",
        "eco_verdict": "Low carbon|Moderate carbon|High carbon",
        "notes": "1-2 sentence pitch covering comfort, route, frequency",
        "booking_hint": "string e.g. 'Search on Trainline or Rail Europe'"
      }
    ],
    "hotels": [
      {
        "hotel_name": "string",
        "hotel_address": "string",
        "price_per_night": "string (e.g. '£120')",
        "hotel_image_url": "https://... public image URL",
        "geo_coordinates": { "latitude": 0.0, "longitude": 0.0 },
        "rating": 4.5,
        "description": "short description",
        "eco_certified": false
      }
    ],
    "itinerary": [
      {
        "day": 1,
        "date": "${tripData.start_date}",
        "day_plan": "high-level summary of the day",
        "best_time_to_visit_day": "e.g. 'April to June, mornings'",
        "activities": [
          {
            "time": "09:00",
            "place_name": "string",
            "place_details": "string",
            "place_image_url": "https://... public image URL",
            "geo_coordinates": { "latitude": 0.0, "longitude": 0.0 },
            "place_address": "string",
            "ticket_pricing": "string (e.g. 'Free' or '£15')",
            "time_travel_each_location": "string (e.g. '1h 30m')",
            "best_time_to_visit": "string",
            "duration_hours": 2,
            "estimated_cost": 15,
            "carbon_kg": 2.0,
            "type": "museum|restaurant|outdoor_activity|shopping|tour|entertainment_venue|cafe|hiking|cultural_site|beach|adventure_sport|spa_wellness",
            "transport_mode": "walking|bicycle|train|bus|car|taxi",
            "transport_distance_km": 1.5,
            "eco_alternative": "optional eco tip"
          }
        ],
        "meals": { "breakfast": "Suggestion", "lunch": "Suggestion", "dinner": "Suggestion" },
        "daily_cost": 120
      }
    ],
    "packing_tips": ["Tip 1", "Tip 2"],
    "eco_tips": ["Tip 1", "Tip 2"],
    "local_customs": ["Custom 1", "Custom 2"]
  }
}`;

      // Walk the model ladder; retry on retired-model (404) and JSON parse
      // errors only. Auth / quota / permission errors fail fast.
      let lastErr = null;
      for (const modelName of MODEL_CANDIDATES) {
        try {
          const model = makeModel(modelName);
          const result = await model.generateContent(prompt);
          const text = result.response.text();
          const raw = JSON.parse(text);
          const plan = raw.trip_plan || raw;
          logger.info('Gemini itinerary generated', { model: modelName });
          return validateAndEnrichItinerary(plan, tripData, numDays);
        } catch (e) {
          const msg = e?.message || '';
          const retired = msg.includes('404') || msg.includes('no longer available') || msg.includes('not found');
          const parseErr = e instanceof SyntaxError
            || msg.includes('Unterminated')
            || msg.includes('Unexpected token')
            || msg.includes('JSON');
          const retryable = retired || parseErr;
          logger.warn('Gemini model attempt failed', {
            model: modelName, retired, parseErr, retryable, error: msg.slice(0, 180),
          });
          lastErr = e;
          if (!retryable) break;
        }
      }
      throw lastErr || new Error('Gemini: all model candidates failed');
    });
  } catch (err) {
    logger.error('Gemini API error, falling back to demo', { error: err.message });
    return generateDemoItinerary({ ...tripData, __demoReason: `AI request failed (${err.message.slice(0, 80)}) — showing a sample itinerary.` });
  }
}

// Normalise the Gemini schema to the shape used by storage, UI and the
// carbon engine, keeping legacy aliases so older code keeps working.
function validateAndEnrichItinerary(plan, tripData, _numDays) {
  const out = {
    summary: plan.summary || `A sustainable trip to ${tripData.destination}`,
    origin: plan.origin || tripData.origin || '',
    destination: plan.destination || tripData.destination,
    duration: plan.duration || '',
    group_size: plan.group_size || String(tripData.group_size || 1),
    budget: plan.budget || String(tripData.budget),
    // Preserve demo tags from generateDemoItinerary; real Gemini plans leave them undefined.
    demo_mode: !!plan.demo_mode,
    demo_reason: plan.demo_reason || null,
    hotels: Array.isArray(plan.hotels) ? plan.hotels.map((h) => ({
      hotel_name: h.hotel_name || 'Hotel',
      hotel_address: h.hotel_address || '',
      price_per_night: h.price_per_night || '',
      hotel_image_url: h.hotel_image_url || null,
      geo_coordinates: h.geo_coordinates || h.geo_cordinates || null,
      rating: typeof h.rating === 'number' ? h.rating : parseFloat(h.rating) || null,
      description: h.description || '',
      eco_certified: !!h.eco_certified,
    })) : [],
    transport_options: Array.isArray(plan.transport_options)
      ? plan.transport_options.map((t) => ({
          mode: t.mode || 'train',
          provider: t.provider || '',
          label: t.label || `${t.provider || ''} ${(t.mode || '').replace(/_/g, ' ')}`.trim(),
          duration_hours: typeof t.duration_hours === 'number' ? t.duration_hours : parseFloat(t.duration_hours) || null,
          price_estimate: t.price_estimate || '',
          eco_verdict: t.eco_verdict || 'Moderate carbon',
          notes: t.notes || '',
          booking_hint: t.booking_hint || '',
        }))
      : [],
    days: [],
    packing_tips: plan.packing_tips || [],
    eco_tips: plan.eco_tips || [],
    local_customs: plan.local_customs || [],
  };

  const rawDays = Array.isArray(plan.itinerary) ? plan.itinerary : (Array.isArray(plan.days) ? plan.days : []);

  out.days = rawDays.map((day, i) => {
    const date = day.date || format(addDays(new Date(tripData.start_date), i), 'yyyy-MM-dd');
    const activities = Array.isArray(day.activities) ? day.activities.map((act, j) => {
      const geo = act.geo_coordinates || act.geo_cordinates || {};
      const lat = act.latitude ?? geo.latitude;
      const lng = act.longitude ?? geo.longitude;

      // Fall back to parsing ticket_pricing when estimated_cost is missing.
      let estCost = act.estimated_cost;
      if (estCost == null && act.ticket_pricing) {
        const m = String(act.ticket_pricing).match(/([\d.]+)/);
        estCost = m ? parseFloat(m[1]) : 0;
      }

      return {
        id: act.id || `${i + 1}-${j + 1}`,
        time: act.time || `${9 + j * 2}:00`,
        place_name: act.place_name || act.title || `Activity ${j + 1}`,
        place_details: act.place_details || act.description || '',
        place_image_url: act.place_image_url || act.photo_url || null,
        place_address: act.place_address || act.location || '',
        geo_coordinates: { latitude: lat ?? null, longitude: lng ?? null },
        ticket_pricing: act.ticket_pricing || (estCost ? String(estCost) : 'Free'),
        time_travel_each_location: act.time_travel_each_location || '',
        best_time_to_visit: act.best_time_to_visit || '',
        // Legacy aliases kept for the carbon engine, map and PDF export.
        title: act.place_name || act.title || `Activity ${j + 1}`,
        description: act.place_details || act.description || '',
        location: act.place_address || act.location || '',
        latitude: lat ?? null,
        longitude: lng ?? null,
        photo_url: act.place_image_url || act.photo_url || null,
        duration_hours: act.duration_hours || 2,
        estimated_cost: estCost || 0,
        carbon_kg: act.carbon_kg ?? 1.0,
        type: act.type || 'outdoor_activity',
        transport_mode: act.transport_mode || 'walking',
        transport_distance_km: act.transport_distance_km || 0,
        eco_alternative: act.eco_alternative || null,
      };
    }) : [];

    return {
      day: i + 1,
      date,
      theme: day.theme || day.day_plan || `Day ${i + 1}`,
      day_plan: day.day_plan || day.theme || '',
      best_time_to_visit_day: day.best_time_to_visit_day || '',
      activities,
      meals: day.meals || { breakfast: 'Local option', lunch: 'Local option', dinner: 'Local option' },
      daily_cost: day.daily_cost || activities.reduce((s, a) => s + (a.estimated_cost || 0), 0),
    };
  });

  if (out.days.length === 0) {
    return generateDemoItinerary({ ...tripData, __demoReason: 'AI returned an empty itinerary — showing a sample itinerary.' });
  }

  return out;
}

export function generateDemoItinerary(tripData) {
  const numDays = differenceInDays(new Date(tripData.end_date), new Date(tripData.start_date)) + 1;

  const activityTemplates = [
    { title: 'Morning Walking Tour', type: 'tour', duration_hours: 2.5, cost: 15, carbon: 0.5, transport: 'walking', distance: 0.5, desc: 'Discover the neighbourhood on foot with a local guide' },
    { title: 'Visit Local Museum', type: 'museum', duration_hours: 2, cost: 12, carbon: 2.0, transport: 'walking', distance: 0.8, desc: 'Explore local history and culture' },
    { title: 'Lunch at Local Restaurant', type: 'restaurant', duration_hours: 1.5, cost: 20, carbon: 3.5, transport: 'walking', distance: 0.3, desc: 'Farm-to-table dining with seasonal ingredients' },
    { title: 'Park & Gardens Visit', type: 'outdoor_activity', duration_hours: 2, cost: 0, carbon: 0.5, transport: 'bicycle', distance: 2.0, desc: 'Relax in scenic green spaces' },
    { title: 'Café & Street Market', type: 'cafe', duration_hours: 1.5, cost: 8, carbon: 0.8, transport: 'walking', distance: 0.4, desc: 'Browse artisan goods and enjoy local coffee' },
    { title: 'Cycling along the Waterfront', type: 'outdoor_activity', duration_hours: 2, cost: 10, carbon: 0, transport: 'bicycle', distance: 8.0, desc: 'Scenic bike ride with stunning views' },
    { title: 'Cultural Centre Visit', type: 'cultural_site', duration_hours: 2, cost: 18, carbon: 2.0, transport: 'train', distance: 3.0, desc: 'Immerse yourself in local art and performance' },
    { title: 'Sunset Viewpoint Hike', type: 'hiking', duration_hours: 2.5, cost: 0, carbon: 0.5, transport: 'walking', distance: 1.5, desc: 'Gentle hike rewarded by panoramic sunset views' },
    { title: 'Traditional Dinner Experience', type: 'restaurant', duration_hours: 2, cost: 35, carbon: 3.5, transport: 'bus', distance: 2.0, desc: 'Multi-course meal featuring regional specialities' },
    { title: 'Morning Yoga in the Park', type: 'outdoor_activity', duration_hours: 1, cost: 5, carbon: 0, transport: 'walking', distance: 0.3, desc: 'Start the day with outdoor mindfulness' },
  ];

  const hotels = [
    { hotel_name: 'Eco Lodge Central', hotel_address: `${tripData.destination} Central`, price_per_night: '£85', hotel_image_url: null, geo_coordinates: { latitude: 48.8566, longitude: 2.3522 }, rating: 4.4, description: 'Locally run eco lodge with solar heating and farm-to-table breakfast.', eco_certified: true },
    { hotel_name: 'Green Boutique Hotel', hotel_address: `${tripData.destination} Old Town`, price_per_night: '£130', hotel_image_url: null, geo_coordinates: { latitude: 48.8580, longitude: 2.3500 }, rating: 4.6, description: 'Boutique hotel with green certification and cycling hire.', eco_certified: true },
    { hotel_name: 'Budget Stay Hostel', hotel_address: `${tripData.destination} Station Area`, price_per_night: '£42', hotel_image_url: null, geo_coordinates: { latitude: 48.8530, longitude: 2.3490 }, rating: 4.1, description: 'Affordable shared rooms next to the main transport hub.', eco_certified: false },
    { hotel_name: 'Riverside Retreat', hotel_address: `${tripData.destination} Riverside`, price_per_night: '£175', hotel_image_url: null, geo_coordinates: { latitude: 48.8600, longitude: 2.3540 }, rating: 4.7, description: 'Quiet riverside hotel with spa and locally-sourced cuisine.', eco_certified: false },
  ];

  const days = [];
  for (let d = 0; d < numDays; d++) {
    const dayActivities = [];
    const shuffled = [...activityTemplates].sort(() => Math.random() - 0.5);
    const count = Math.min(5, shuffled.length);

    for (let a = 0; a < count; a++) {
      const tpl = shuffled[a];
      const lat = 48.85 + (Math.random() - 0.5) * 0.05;
      const lng = 2.35 + (Math.random() - 0.5) * 0.05;
      dayActivities.push({
        id: `${d + 1}-${a + 1}`,
        time: `${String(8 + a * 2).padStart(2, '0')}:00`,
        place_name: tpl.title,
        place_details: tpl.desc,
        place_image_url: null,
        place_address: `${tripData.destination} — Central Area`,
        geo_coordinates: { latitude: lat, longitude: lng },
        ticket_pricing: tpl.cost ? `£${tpl.cost}` : 'Free',
        time_travel_each_location: `${tpl.duration_hours}h`,
        best_time_to_visit: 'All day',
        title: tpl.title,
        description: tpl.desc,
        location: `${tripData.destination} — Central Area`,
        latitude: lat,
        longitude: lng,
        duration_hours: tpl.duration_hours,
        estimated_cost: tpl.cost,
        carbon_kg: tpl.carbon,
        type: tpl.type,
        transport_mode: tpl.transport,
        transport_distance_km: tpl.distance,
        eco_alternative: tpl.transport !== 'walking' ? 'Consider walking or cycling for this short journey' : null,
        photo_url: null,
      });
    }

    const dailyCost = dayActivities.reduce((s, a) => s + a.estimated_cost, 0);
    days.push({
      day: d + 1,
      date: format(addDays(new Date(tripData.start_date), d), 'yyyy-MM-dd'),
      theme: d === 0 ? 'Arrival & Orientation' : d === numDays - 1 ? 'Final Explorations' : `Day ${d + 1} Adventures`,
      day_plan: d === 0 ? 'Arrive, settle into your eco lodge, and explore on foot.' : `Explore more of ${tripData.destination} by low-carbon transport.`,
      best_time_to_visit_day: 'Morning to early evening',
      activities: dayActivities,
      meals: { breakfast: 'Local bakery', lunch: 'Neighbourhood bistro', dinner: 'Traditional restaurant' },
      daily_cost: dailyCost,
    });
  }

  // Generic transport options sorted low-to-high carbon.
  const transport_options = [
    {
      mode: 'train_international',
      provider: 'High-speed rail',
      label: 'High-speed rail',
      duration_hours: 4,
      price_estimate: '£60-£150',
      eco_verdict: 'Low carbon',
      notes: 'City-centre to city-centre, no airport transfer, frequent departures.',
      booking_hint: 'Search on Trainline or Rail Europe',
    },
    {
      mode: 'coach',
      provider: 'FlixBus',
      label: 'Long-distance coach',
      duration_hours: 8,
      price_estimate: '£25-£60',
      eco_verdict: 'Low carbon',
      notes: 'Slowest but cheapest and very low emissions per passenger.',
      booking_hint: 'Search on FlixBus or National Express',
    },
    {
      mode: 'flight_short_haul',
      provider: 'Major short-haul carriers',
      label: 'Short-haul flight',
      duration_hours: 3.5,
      price_estimate: '£80-£220',
      eco_verdict: 'High carbon',
      notes: 'Fastest door-to-door beyond ~800km but biggest carbon hit.',
      booking_hint: 'Search on Skyscanner or Google Flights',
    },
  ];

  return {
    summary: `A sustainable ${numDays}-day trip to ${tripData.destination}, featuring walking tours, local cuisine, cultural experiences, and eco-friendly transport options.`,
    origin: tripData.origin || '',
    destination: tripData.destination,
    duration: `${numDays} days`,
    group_size: String(tripData.group_size || 1),
    budget: String(tripData.budget),
    hotels,
    transport_options,
    days,
    packing_tips: ['Reusable water bottle', 'Comfortable walking shoes', 'Light layers for changing weather', 'Reusable shopping bag'],
    eco_tips: ['Use public transport instead of taxis', 'Choose restaurants with locally-sourced ingredients', 'Walk or cycle for short distances', 'Carry a reusable water bottle'],
    local_customs: ['Greet locals politely', 'Respect quiet hours', 'Tip appropriately for the region'],
    // Flag the demo fallback so the UI can clearly label it.
    demo_mode: true,
    demo_reason: tripData.__demoReason || 'Gemini unavailable — using a canned sample itinerary',
  };
}
