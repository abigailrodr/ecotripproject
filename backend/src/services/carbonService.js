// Bridges Postgres emission_factors rows to carbonEngine.js (trip totals, green score, eco tips).
import EmissionFactor from '../models/EmissionFactor.js';
import logger from '../utils/logger.js';
import {
  DEFAULT_FACTORS,
  computeTripCarbon,
  computeGreenScore,
  ecoAlternativesForLeg,
  PARIS_DAILY_BUDGET_KG,
  UK_AVG_DAILY_TOURISM_KG,
} from './carbonEngine.js';

// Map DB sub_category slugs onto the engine's mode/type keys.
const TRANSPORT_DB_TO_ENGINE = {
  walking: 'walking',
  bicycle: 'bicycle',
  train_national: 'train',
  train_international: 'train_international',
  train_underground: 'train_underground',
  train_light_rail: 'tram',
  bus_local: 'bus',
  bus_coach: 'coach',
  car_average: 'car',
  car_small: 'car',
  car_medium: 'car',
  car_large: 'car',
  car_electric: 'car_electric',
  taxi_regular: 'taxi',
  taxi_black_cab: 'taxi',
  motorcycle_small: 'motorcycle',
  motorcycle_large: 'motorcycle',
  ferry_foot: 'ferry',
  ferry_car: 'ferry',
  flight_short_haul: 'flight_short_haul',
  flight_long_haul: 'flight_long_haul',
  flight_domestic: 'flight_domestic',
};

const ACTIVITY_DB_TO_ENGINE = {
  museum_indoor: 'museum',
  restaurant_meal: 'restaurant',
  fast_food_meal: 'fast_food_meal',
  cafe_snack: 'cafe',
  shopping_mall: 'shopping',
  outdoor_activity: 'outdoor_activity',
  tour_guided: 'tour',
  entertainment_venue: 'entertainment_venue',
  theme_park: 'theme_park',
  spa_wellness: 'spa_wellness',
  water_sports: 'water_sports',
};

/**
 * Load emission factors from the database and return them in the engine's shape.
 * Falls back to DEFAULT_FACTORS on DB error so the engine always works.
 */
export async function loadFactorsFromDb() {
  try {
    const rows = await EmissionFactor.getAll();
    const out = { transport: {}, accommodation: {}, activity: {} };
    for (const r of rows) {
      const factor = parseFloat(r.factor_kg_per_unit);
      if (r.category === 'transport') {
        const key = TRANSPORT_DB_TO_ENGINE[r.sub_category] || r.sub_category;
        out.transport[key] = factor;
      } else if (r.category === 'accommodation') {
        out.accommodation[r.sub_category] = factor;
      } else if (r.category === 'activity') {
        const key = ACTIVITY_DB_TO_ENGINE[r.sub_category] || r.sub_category;
        out.activity[key] = factor;
      }
    }
    // Merge onto defaults so every key is guaranteed present.
    return {
      transport: { ...DEFAULT_FACTORS.transport, ...out.transport },
      accommodation: { ...DEFAULT_FACTORS.accommodation, ...out.accommodation },
      activity: { ...DEFAULT_FACTORS.activity, ...out.activity },
    };
  } catch (err) {
    logger.error('Failed to load emission factors from DB, using defaults', { error: err.message });
    return DEFAULT_FACTORS;
  }
}

// Authoritative trip footprint: loads factors then delegates to computeTripCarbon.
export async function calculateTripEmissions(tripData) {
  const factors = await loadFactorsFromDb();
  const result = computeTripCarbon(tripData, factors);
  return {
    // `transport` here = main journey + local legs (UI "transport" bar uses the sum).
    transport: parseFloat((result.main_journey.emissions_kg + result.local_transport_kg).toFixed(2)),
    main_journey: result.main_journey,
    local_transport: result.local_transport_kg,
    accommodation: result.accommodation_kg,
    activities: result.activities_kg,
    total: result.total_kg,
    per_person_per_day: result.per_person_per_day_kg,
    group_size: result.group_size,
    num_days: result.num_days,
    num_nights: result.num_nights,
    rooms_used: result.rooms_used,
  };
}

// Converts total trip kg → per-person-per-day then applies engine score curve.
export function calculateGreenScore(totalCarbonKg, tripDays, groupSize = 1) {
  const denom = Math.max(1, tripDays) * Math.max(1, groupSize);
  const pppd = totalCarbonKg / denom;
  return computeGreenScore(pppd);
}

export async function getEcoAlternatives(currentMode, distanceKm, groupSize = 1) {
  const factors = await loadFactorsFromDb();
  return ecoAlternativesForLeg(currentMode, distanceKm, groupSize, factors);
}

/** Benchmarks the frontend uses in the "carbon context" card. */
export function getBenchmarks() {
  return {
    paris_daily_budget_kg: PARIS_DAILY_BUDGET_KG,
    uk_avg_daily_tourism_kg: UK_AVG_DAILY_TOURISM_KG,
  };
}
