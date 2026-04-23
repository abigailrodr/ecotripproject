/**
 * Trip orchestration service. Sits between routes/trips.js and the four
 * specialist services. Pipeline:
 *   1. Geocode origin + destination in parallel.
 *   2. Generate itinerary skeleton from Gemini.
 *   3. Enrich activities and hotels with real Places data (photo, website,
 *      maps URL) using a small concurrency limit to stay inside the Places
 *      per-second quota.
 *   4. Score every transport option with our own DEFRA-based maths.
 *   5. Run the carbon engine → breakdown + Green Score.
 *   6. Sum daily_cost for total planned cost.
 *   7. Attach geocode + group context to the itinerary blob.
 *
 * recalculateTrip (bottom) re-runs steps 5–6 only; it's called when the
 * user edits the itinerary in ItineraryEditor.jsx.
 */

import { generateItinerary } from './geminiService.js';
import { geocodeDestination, getPlaceDetailsByName } from './googlePlacesService.js';
import { calculateTripEmissions, calculateGreenScore, loadFactorsFromDb } from './carbonService.js';
import { haversineKm, getTransportFactor } from './carbonEngine.js';
import logger from '../utils/logger.js';
import { differenceInDays } from 'date-fns';

/** Concurrency-limited map: at most `concurrency` promises in flight at once. */
async function pMap(items, mapper, concurrency = 4) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      out[i] = await mapper(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

function bookingDeeplink(name, destination) {
  const q = encodeURIComponent(`${name} ${destination}`.trim());
  return `https://www.booking.com/searchresults.html?ss=${q}`;
}

export async function generateTrip(tripData) {
  logger.info('Starting trip generation', { destination: tripData.destination });

  // 1. Geocode destination AND origin in parallel.
  const [destGeo, originGeo] = await Promise.all([
    geocodeDestination(tripData.destination),
    tripData.origin ? geocodeDestination(tripData.origin) : Promise.resolve(null),
  ]);
  logger.info('Geocoded locations', { destGeo, originGeo });

  // 2. Generate itinerary skeleton via Gemini.
  const itinerary = await generateItinerary({
    ...tripData,
    origin_geo: originGeo,
    destination_geo: destGeo,
  });
  logger.info('Itinerary generated', { days: itinerary.days?.length });

  // 3. Enrich activities with real Places data (photo, website, maps URL).
  if (itinerary.days) {
    const allActivities = itinerary.days.flatMap((d) => d.activities || []);
    await pMap(allActivities, async (activity) => {
      try {
        const details = await getPlaceDetailsByName(
          activity.place_name || activity.title,
          tripData.destination
        );
        // Gemini often hallucinates image URLs; only render a photo we
        // sourced from Places, otherwise fall back to the category icon.
        if (details?.photo_url) {
          activity.photo_url = details.photo_url;
          activity.place_image_url = details.photo_url;
        } else {
          activity.photo_url = null;
          activity.place_image_url = null;
        }
        if (details) {
          activity.website_url = details.website || activity.website_url || null;
          activity.maps_url = details.maps_url || activity.maps_url || null;
          activity.place_id = activity.place_id || details.place_id || null;
          if (details.rating && !activity.rating) activity.rating = details.rating;
          if (details.formatted_address && !activity.place_address) activity.place_address = details.formatted_address;
          if ((activity.latitude == null || Number.isNaN(activity.latitude)) && details.latitude != null) {
            activity.latitude = details.latitude;
            activity.longitude = details.longitude;
            activity.geo_coordinates = { latitude: details.latitude, longitude: details.longitude };
          }
        }
      } catch {
        activity.photo_url = null;
        activity.place_image_url = null;
      }
    }, 4);
  }
  logger.info('Activities enriched with Places data');

  // 3b. Enrich hotels the same way, plus guarantee a booking URL.
  if (itinerary.hotels?.length) {
    await pMap(itinerary.hotels, async (hotel) => {
      try {
        const details = await getPlaceDetailsByName(hotel.hotel_name, tripData.destination);
        if (details?.photo_url) {
          hotel.hotel_image_url = details.photo_url;
        } else {
          hotel.hotel_image_url = null;
        }
        if (details) {
          hotel.website_url = details.website || hotel.website_url || null;
          hotel.maps_url = details.maps_url || hotel.maps_url || null;
          hotel.place_id = hotel.place_id || details.place_id || null;
          if (details.rating && !hotel.rating) hotel.rating = details.rating;
          if (details.formatted_address && !hotel.hotel_address) hotel.hotel_address = details.formatted_address;
          if (details.latitude != null && !hotel.geo_coordinates?.latitude) {
            hotel.geo_coordinates = { latitude: details.latitude, longitude: details.longitude };
          }
        }
      } catch {
        hotel.hotel_image_url = null;
      }
      // Always provide a bookable URL, even when the hotel has no website.
      hotel.booking_url = hotel.website_url
        || hotel.booking_url
        || bookingDeeplink(hotel.hotel_name, tripData.destination);
    }, 4);
  }
  logger.info('Hotels enriched with Places data');

  // 3c. Score every transport option ourselves (distance × DEFRA factor ×
  // group size) so the UI numbers match the committed-choice calculation.
  if (Array.isArray(itinerary.transport_options) && itinerary.transport_options.length) {
    let oneWayKm = 0;
    if (originGeo && destGeo && originGeo.latitude != null && destGeo.latitude != null) {
      oneWayKm = haversineKm(originGeo.latitude, originGeo.longitude, destGeo.latitude, destGeo.longitude);
    }
    const factors = await loadFactorsFromDb();
    const groupSize = tripData.group_size || 1;
    itinerary.transport_options = itinerary.transport_options.map((opt) => {
      const factor = getTransportFactor(opt.mode, factors);
      const co2 = oneWayKm > 0 ? oneWayKm * 2 * factor * groupSize : null;
      return {
        ...opt,
        one_way_km: oneWayKm > 0 ? Math.round(oneWayKm) : null,
        estimated_carbon_kg: co2 != null ? parseFloat(co2.toFixed(2)) : null,
      };
    });
  }

  // 4. Authoritative carbon breakdown.
  const emissions = await calculateTripEmissions({
    ...tripData,
    origin_geo: originGeo,
    destination_geo: destGeo,
    days: itinerary.days,
  });
  logger.info('Emissions calculated', emissions);

  // Carbon breakdown for the UI and stats aggregator.
  itinerary.carbon_breakdown = {
    main_journey: emissions.main_journey,
    transport: emissions.transport,
    local_transport: emissions.local_transport,
    accommodation: emissions.accommodation,
    activities: emissions.activities,
  };
  itinerary.carbon_context = {
    total_kg: emissions.total,
    per_person_per_day_kg: emissions.per_person_per_day,
    group_size: emissions.group_size,
    num_days: emissions.num_days,
    num_nights: emissions.num_nights,
    rooms_used: emissions.rooms_used,
  };

  // 5. Green score (scales by group size, per person per day).
  const numDays = differenceInDays(new Date(tripData.end_date), new Date(tripData.start_date)) + 1;
  const greenScore = calculateGreenScore(emissions.total, numDays, tripData.group_size || 1);

  // 6. Total planned cost.
  let totalCost = 0;
  if (itinerary.days) {
    for (const day of itinerary.days) {
      totalCost += day.daily_cost || 0;
    }
  }

  // 7. Attach geocode + group context so the UI can recalculate offline.
  itinerary.destination_geo = {
    formatted_address: destGeo.formatted_address,
    latitude: destGeo.latitude,
    longitude: destGeo.longitude,
    place_id: destGeo.place_id,
  };
  if (originGeo) {
    itinerary.origin_geo = {
      formatted_address: originGeo.formatted_address,
      latitude: originGeo.latitude,
      longitude: originGeo.longitude,
      place_id: originGeo.place_id,
    };
  }

  itinerary.origin = tripData.origin;
  itinerary.group_size = tripData.group_size || 1;

  return {
    origin: tripData.origin,
    destination: tripData.destination,
    start_date: tripData.start_date,
    end_date: tripData.end_date,
    budget: tripData.budget,
    currency: tripData.currency || 'GBP',
    group_size: tripData.group_size || 1,
    interests: tripData.interests,
    travel_style: tripData.travel_style,
    accommodation_preference: tripData.accommodation_preference,
    transport_preference: tripData.transport_preference,
    carbon_budget_kg: tripData.carbon_budget_kg || null,
    itinerary,
    total_carbon_kg: emissions.total,
    total_cost: parseFloat(totalCost.toFixed(2)),
    green_score: greenScore,
  };
}

/**
 * Re-run the carbon engine against an edited itinerary without regenerating
 * it. Used by /trips/:id/recalculate and /trips/:id/selections. Resolution
 * precedence: explicit selected_transport/hotel → edited main_journey_mode /
 * accommodation_preference → inferred defaults.
 */
export async function recalculateTrip(tripData) {
  const sel = tripData.selected_transport || null;
  const selHotel = tripData.selected_hotel || null;

  const mainJourneyMode = sel?.mode
    ?? tripData.itinerary?.main_journey_mode
    ?? null;
  const accommodationPreference = selHotel?.eco_rating
    ?? selHotel?.accommodation_type
    ?? tripData.accommodation_preference;

  const emissions = await calculateTripEmissions({
    origin: tripData.origin,
    destination: tripData.destination,
    origin_geo: tripData.itinerary?.origin_geo,
    destination_geo: tripData.itinerary?.destination_geo,
    group_size: tripData.group_size || 1,
    accommodation_preference: accommodationPreference,
    transport_preference: tripData.transport_preference,
    main_journey_mode: mainJourneyMode,
    days: tripData.itinerary?.days || [],
  });

  const numDays = differenceInDays(new Date(tripData.end_date), new Date(tripData.start_date)) + 1;
  const greenScore = calculateGreenScore(emissions.total, numDays, tripData.group_size || 1);

  let totalCost = 0;
  for (const day of tripData.itinerary?.days || []) {
    // Prefer the day-level rollup; `== null` lets an explicit 0 stand.
    if (day.daily_cost != null) {
      totalCost += Number(day.daily_cost) || 0;
    } else {
      for (const act of day.activities || []) totalCost += act.estimated_cost || 0;
    }
  }

  return {
    total_carbon_kg: emissions.total,
    green_score: greenScore,
    total_cost: parseFloat(totalCost.toFixed(2)),
    carbon_breakdown: {
      main_journey: emissions.main_journey,
      transport: emissions.transport,
      local_transport: emissions.local_transport,
      accommodation: emissions.accommodation,
      activities: emissions.activities,
    },
    carbon_context: {
      total_kg: emissions.total,
      per_person_per_day_kg: emissions.per_person_per_day,
      group_size: emissions.group_size,
      num_days: emissions.num_days,
      num_nights: emissions.num_nights,
      rooms_used: emissions.rooms_used,
    },
  };
}
