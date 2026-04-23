/**
 * Frontend mirror of backend/src/services/carbonEngine.js.
 *
 * Runs in the browser so the ItineraryEditor banner updates as the user
 * types; the backend remains authoritative and overwrites these optimistic
 * numbers as soon as the edit is saved. Intentionally dependency-free so
 * Vite can bundle it without pulling in any Node-only modules.
 */

export const PARIS_DAILY_BUDGET_KG = 6.6;
export const UK_AVG_DAILY_TOURISM_KG = 20.0;

export const DEFAULT_FACTORS = {
  transport: {
    walking: 0, bicycle: 0,
    train: 0.035, train_international: 0.005, train_underground: 0.028, tram: 0.030,
    bus: 0.101, coach: 0.027,
    car: 0.168, car_electric: 0.039,
    taxi: 0.208, motorcycle: 0.113, ferry: 0.019,
    flight_domestic: 0.246, flight_short_haul: 0.158, flight_long_haul: 0.148,
  },
  accommodation: {
    camping: 2.3, eco_lodge: 4.8, hostel: 8.2, airbnb: 12.0,
    hotel_budget: 14.8, hotel_standard: 20.2, hotel_luxury: 34.1,
  },
  activity: {
    museum: 2.0, museum_indoor: 2.0, cultural_site: 2.0,
    restaurant: 3.5, restaurant_meal: 3.5, fast_food_meal: 2.1,
    cafe: 0.8, cafe_snack: 0.8,
    shopping: 1.0, shopping_mall: 1.0,
    outdoor_activity: 0.5, hiking: 0.5, beach: 0.5,
    tour: 3.0, tour_guided: 3.0,
    entertainment_venue: 1.5, theme_park: 8.5,
    spa_wellness: 4.2, water_sports: 6.5, adventure_sport: 6.5,
    photography: 0.3, music: 1.5,
  },
};

export function haversineKm(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((v) => v == null || Number.isNaN(Number(v)))) return 0;
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function inferMainJourneyMode(distanceKm, userPreference) {
  if (userPreference && userPreference !== 'mixed') {
    if (['train', 'bus', 'car'].includes(userPreference) && distanceKm > 1500) return 'flight_short_haul';
    return userPreference;
  }
  if (distanceKm < 5) return 'walking';
  if (distanceKm < 50) return 'car';
  if (distanceKm < 1000) return 'train';
  if (distanceKm < 3700) return 'flight_short_haul';
  return 'flight_long_haul';
}

const tFactor = (m, f = DEFAULT_FACTORS) => f.transport[m] ?? f.transport.car;
const aFactor = (t, f = DEFAULT_FACTORS) => f.accommodation[t] ?? f.accommodation.hotel_standard;
const acFactor = (t, f = DEFAULT_FACTORS) => f.activity[t] ?? f.activity.outdoor_activity;

// Re-exports so UI cards can score individual options (e.g. a CO₂e badge per hotel).
export const getTransportFactor = tFactor;
export const getAccommodationFactor = aFactor;

function roomsNeeded(type, group) {
  const cap = { hostel: 1, camping: 4, eco_lodge: 2.5, airbnb: 2.5, hotel_budget: 2, hotel_standard: 2, hotel_luxury: 2 }[type] || 2;
  return Math.max(1, Math.ceil((group || 1) / cap));
}

function durationMult(h) {
  if (!h || h <= 0) return 1;
  return Math.sqrt(h / 2);
}

const pickLat = (a) => a?.latitude ?? a?.geo_coordinates?.latitude ?? null;
const pickLon = (a) => a?.longitude ?? a?.geo_coordinates?.longitude ?? null;
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

export function computeTripCarbon(tripData, factorOverride) {
  const factors = factorOverride || DEFAULT_FACTORS;
  const groupSize = Math.max(1, parseInt(tripData.group_size, 10) || 1);
  const days = Array.isArray(tripData.days) ? tripData.days : [];
  const numDays = Math.max(1, days.length);

  let mainJourney = { distance_km: 0, mode: 'walking', emissions_kg: 0 };
  const og = tripData.origin_geo;
  const dg = tripData.destination_geo;
  if (og && dg && og.latitude != null && dg.latitude != null) {
    const oneWay = haversineKm(og.latitude, og.longitude, dg.latitude, dg.longitude);
    const mode = tripData.main_journey_mode || inferMainJourneyMode(oneWay, tripData.transport_preference);
    const factor = tFactor(mode, factors);
    mainJourney = {
      distance_km: round(oneWay, 1),
      mode,
      emissions_kg: round(oneWay * 2 * factor * groupSize, 2),
    };
  }

  let localTransport = 0;
  for (const day of days) {
    const acts = Array.isArray(day.activities) ? day.activities : [];
    for (let i = 1; i < acts.length; i++) {
      const prev = acts[i - 1], cur = acts[i];
      const pLat = pickLat(prev), pLon = pickLon(prev);
      const cLat = pickLat(cur), cLon = pickLon(cur);
      let dKm = 0;
      if (pLat != null && cLat != null) dKm = haversineKm(pLat, pLon, cLat, cLon);
      else if (cur.transport_distance_km) dKm = Number(cur.transport_distance_km) || 0;
      localTransport += dKm * tFactor(cur.transport_mode || 'walking', factors) * groupSize;
    }
  }

  const nights = Math.max(1, numDays - 1);
  const accType = tripData.accommodation_preference || 'hotel_standard';
  const rooms = roomsNeeded(accType, groupSize);
  const accommodation = nights * aFactor(accType, factors) * rooms;

  let activitiesKg = 0;
  for (const day of days) {
    for (const act of day.activities || []) {
      activitiesKg += acFactor(act.type, factors) * durationMult(act.duration_hours) * groupSize;
    }
  }

  const total = mainJourney.emissions_kg + localTransport + accommodation + activitiesKg;
  const perPersonPerDay = total / (numDays * groupSize);

  return {
    main_journey: mainJourney,
    local_transport_kg: round(localTransport, 2),
    accommodation_kg: round(accommodation, 2),
    activities_kg: round(activitiesKg, 2),
    total_kg: round(total, 2),
    per_person_per_day_kg: round(perPersonPerDay, 2),
    group_size: groupSize, num_days: numDays, num_nights: nights, rooms_used: rooms,
  };
}

export function computeGreenScore(perPersonPerDayKg) {
  if (!Number.isFinite(perPersonPerDayKg) || perPersonPerDayKg <= 0) return 100;
  const x = perPersonPerDayKg;
  const paris = PARIS_DAILY_BUDGET_KG;
  const ukAvg = UK_AVG_DAILY_TOURISM_KG;
  let score;
  if (x <= paris)          score = 100 - (20 * (x / paris));
  else if (x <= ukAvg)     score = 80 - (30 * ((x - paris) / (ukAvg - paris)));
  else if (x <= 2 * ukAvg) score = 50 - (50 * ((x - ukAvg) / ukAvg));
  else                     score = 0;
  return Math.round(Math.max(0, Math.min(100, score)));
}

export function ecoAlternativesForLeg(currentMode, distanceKm, groupSize = 1, factors = DEFAULT_FACTORS) {
  if (distanceKm <= 0) return [];
  const candidates = ['walking', 'bicycle', 'train', 'train_underground', 'bus', 'coach'];
  const cur = distanceKm * tFactor(currentMode, factors) * groupSize;
  const out = [];
  for (const mode of candidates) {
    if (mode === currentMode) continue;
    if (mode === 'walking' && distanceKm > 5) continue;
    if (mode === 'bicycle' && distanceKm > 20) continue;
    if (mode === 'coach' && distanceKm < 100) continue;
    const alt = distanceKm * tFactor(mode, factors) * groupSize;
    const savings = cur - alt;
    if (savings > 0.05) out.push({ mode, distance_km: round(distanceKm, 2), emissions_kg: round(alt, 3), savings_kg: round(savings, 3) });
  }
  return out.sort((a, b) => b.savings_kg - a.savings_kg);
}

export const TRANSPORT_MODES = [
  'walking', 'bicycle', 'train', 'train_underground', 'tram', 'bus', 'coach',
  'car', 'car_electric', 'taxi', 'motorcycle', 'ferry',
  'flight_domestic', 'flight_short_haul', 'flight_long_haul',
];

export const ACTIVITY_TYPES = [
  'museum', 'cultural_site', 'restaurant', 'cafe', 'shopping',
  'outdoor_activity', 'hiking', 'beach', 'tour', 'entertainment_venue',
  'theme_park', 'spa_wellness', 'water_sports', 'adventure_sport',
  'photography', 'music',
];
