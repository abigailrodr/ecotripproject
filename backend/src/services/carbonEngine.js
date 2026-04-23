/**
 * EcoTrip Carbon Engine — pure, side-effect-free functions imported by both
 * the Node backend and the Vite/React frontend so the live recalculator and
 * the authoritative server calculation share one code path.
 *
 * Model:
 *   total = main_journey + local_transport + accommodation + activities
 *   main_journey     = (one-way km) × 2 × mode_factor × group_size
 *   local_transport  = Σ haversine(prev, cur) × mode_factor × group_size
 *   accommodation    = nights × type_factor × ⌈group_size / room_capacity⌉
 *   activities       = Σ base_factor × √(duration_h / 2) × group_size
 *
 * Factor sources: UK DESNZ/DEFRA annual conversion factors, Hot or Cool
 * 1.5-Degree Lifestyles 2022 (Paris budget), IPCC AR6 WG3 Ch.10. DB rows in
 * `emission_factors` override DEFAULT_FACTORS when present.
 */

export const PARIS_DAILY_BUDGET_KG = 6.6;
export const UK_AVG_DAILY_TOURISM_KG = 20.0;

/** Default factors (kg CO₂e per unit). Overridden by the emission_factors DB table. */
export const DEFAULT_FACTORS = {
  transport: {
    walking: 0.0,
    bicycle: 0.0,
    train: 0.035,
    train_international: 0.005,   // Eurostar-class high-speed rail
    train_underground: 0.028,
    tram: 0.030,
    bus: 0.101,
    coach: 0.027,
    car: 0.168,                   // average petrol car
    car_electric: 0.039,
    taxi: 0.208,
    motorcycle: 0.113,
    ferry: 0.019,
    flight_domestic: 0.246,       // economy, radiative forcing included
    flight_short_haul: 0.158,     // <3700 km, economy, RF included
    flight_long_haul: 0.148,      // >3700 km, economy, RF included
  },
  accommodation: {
    camping: 2.3,
    eco_lodge: 4.8,
    hostel: 8.2,
    airbnb: 12.0,
    hotel_budget: 14.8,
    hotel_standard: 20.2,
    hotel_luxury: 34.1,
  },
  activity: {
    museum: 2.0,
    museum_indoor: 2.0,
    cultural_site: 2.0,
    restaurant: 3.5,
    restaurant_meal: 3.5,
    fast_food_meal: 2.1,
    cafe: 0.8,
    cafe_snack: 0.8,
    shopping: 1.0,
    shopping_mall: 1.0,
    outdoor_activity: 0.5,
    hiking: 0.5,
    beach: 0.5,
    tour: 3.0,
    tour_guided: 3.0,
    entertainment_venue: 1.5,
    theme_park: 8.5,
    spa_wellness: 4.2,
    water_sports: 6.5,
    adventure_sport: 6.5,
    photography: 0.3,
    music: 1.5,
  },
};

/** Great-circle distance in km between two (lat,lon) points. */
export function haversineKm(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((v) => v == null || Number.isNaN(Number(v)))) return 0;
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Pick a realistic main-journey mode given distance and user preference. */
export function inferMainJourneyMode(distanceKm, userPreference) {
  if (userPreference && userPreference !== 'mixed') {
    // Surface-mode preferences above 1500 km become a short-haul flight.
    if (['train', 'bus', 'car'].includes(userPreference) && distanceKm > 1500) {
      return 'flight_short_haul';
    }
    return userPreference;
  }
  if (distanceKm < 5) return 'walking';
  if (distanceKm < 50) return 'car';
  if (distanceKm < 1000) return 'train';
  if (distanceKm < 3700) return 'flight_short_haul';
  return 'flight_long_haul';
}

export function getTransportFactor(mode, factors = DEFAULT_FACTORS) {
  const t = factors.transport;
  return t[mode] ?? t.car ?? 0.168;
}

export function getAccommodationFactor(type, factors = DEFAULT_FACTORS) {
  const a = factors.accommodation;
  return a[type] ?? a.hotel_standard ?? 20.2;
}

export function getActivityFactor(type, factors = DEFAULT_FACTORS) {
  const a = factors.activity;
  return a[type] ?? a.outdoor_activity ?? 0.5;
}

/** Rooms (or equivalent units) needed for `groupSize` by accommodation type. */
export function roomsNeeded(accommodationType, groupSize) {
  const perRoom = {
    hostel: 1,
    camping: 4,
    eco_lodge: 2.5,
    airbnb: 2.5,
    hotel_budget: 2,
    hotel_standard: 2,
    hotel_luxury: 2,
  };
  const cap = perRoom[accommodationType] || 2;
  return Math.max(1, Math.ceil((groupSize || 1) / cap));
}

/**
 * Scale an activity's base factor by duration, sub-linearly (sqrt) so short
 * activities stay small without over-penalising long ones. Baseline = 2h.
 */
export function activityDurationMultiplier(durationHours) {
  if (!durationHours || durationHours <= 0) return 1;
  return Math.sqrt(durationHours / 2);
}

/**
 * Compute the full carbon breakdown for a trip.
 * `tripData` carries origin/destination strings, optional geo coords, group
 * size, accommodation & transport preferences, and a `days[]` array with
 * activities. `factorOverride` is an optional DB-loaded factor table with
 * the same shape as DEFAULT_FACTORS.
 */
export function computeTripCarbon(tripData, factorOverride) {
  const factors = factorOverride || DEFAULT_FACTORS;
  const groupSize = Math.max(1, parseInt(tripData.group_size, 10) || 1);
  const days = Array.isArray(tripData.days) ? tripData.days : [];
  const numDays = Math.max(1, days.length);

  // 1. Main journey (return leg × group size).
  let mainJourney = { distance_km: 0, mode: 'walking', emissions_kg: 0 };
  const og = tripData.origin_geo;
  const dg = tripData.destination_geo;
  if (og && dg && og.latitude != null && dg.latitude != null) {
    const oneWay = haversineKm(og.latitude, og.longitude, dg.latitude, dg.longitude);
    const mode = tripData.main_journey_mode ||
                 inferMainJourneyMode(oneWay, tripData.transport_preference);
    const factor = getTransportFactor(mode, factors);
    const emissions = oneWay * 2 * factor * groupSize;
    mainJourney = {
      distance_km: round(oneWay, 1),
      mode,
      emissions_kg: round(emissions, 2),
    };
  }

  // 2. Local transport: haversine between consecutive activities each day.
  let localTransport = 0;
  for (const day of days) {
    const acts = Array.isArray(day.activities) ? day.activities : [];
    for (let i = 1; i < acts.length; i++) {
      const prev = acts[i - 1];
      const cur = acts[i];
      const pLat = pickLat(prev);
      const pLon = pickLon(prev);
      const cLat = pickLat(cur);
      const cLon = pickLon(cur);
      let dKm = 0;
      if (pLat != null && cLat != null) {
        dKm = haversineKm(pLat, pLon, cLat, cLon);
      } else if (cur.transport_distance_km) {
        dKm = Number(cur.transport_distance_km) || 0;
      }
      const mode = cur.transport_mode || 'walking';
      localTransport += dKm * getTransportFactor(mode, factors) * groupSize;
    }
  }

  // 3. Accommodation: N days → N-1 nights, minimum 1.
  const nights = Math.max(1, numDays - 1);
  const accType = tripData.accommodation_preference || 'hotel_standard';
  const rooms = roomsNeeded(accType, groupSize);
  const accommodation = nights * getAccommodationFactor(accType, factors) * rooms;

  // 4. Activities (scaled by duration and group size).
  let activitiesKg = 0;
  for (const day of days) {
    for (const act of day.activities || []) {
      const baseFactor = getActivityFactor(act.type, factors);
      const mult = activityDurationMultiplier(act.duration_hours);
      activitiesKg += baseFactor * mult * groupSize;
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
    group_size: groupSize,
    num_days: numDays,
    num_nights: nights,
    rooms_used: rooms,
  };
}

/**
 * Green score 0–100, piecewise-linear between benchmark anchors:
 *   0 kg → 100,  Paris 6.6 → 80,  UK avg 20 → 50,  2 × UK avg 40 → 0.
 * Piecewise anchors prevent every realistic trip collapsing to near-zero,
 * which happens if only the Paris budget is used as the reference.
 */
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

/** Lower-carbon transport swaps for one leg, filtered by realistic distance bands. */
export function ecoAlternativesForLeg(currentMode, distanceKm, groupSize = 1, factors = DEFAULT_FACTORS) {
  if (distanceKm <= 0) return [];
  const candidates = ['walking', 'bicycle', 'train', 'train_underground', 'bus', 'coach'];
  const currentEmission = distanceKm * getTransportFactor(currentMode, factors) * groupSize;
  const out = [];
  for (const mode of candidates) {
    if (mode === currentMode) continue;
    if (mode === 'walking' && distanceKm > 5) continue;
    if (mode === 'bicycle' && distanceKm > 20) continue;
    if (mode === 'coach' && distanceKm < 100) continue;
    const alt = distanceKm * getTransportFactor(mode, factors) * groupSize;
    const savings = currentEmission - alt;
    if (savings > 0.05) {
      out.push({
        mode,
        distance_km: round(distanceKm, 2),
        emissions_kg: round(alt, 3),
        savings_kg: round(savings, 3),
      });
    }
  }
  return out.sort((a, b) => b.savings_kg - a.savings_kg);
}

// ---------- helpers ----------
function pickLat(a) {
  return a?.latitude ?? a?.geo_coordinates?.latitude ?? null;
}
function pickLon(a) {
  return a?.longitude ?? a?.geo_coordinates?.longitude ?? null;
}
function round(n, dp) {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}
