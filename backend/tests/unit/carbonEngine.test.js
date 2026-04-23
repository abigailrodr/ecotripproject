/**
 * Unit tests for the carbon engine (backend/src/services/carbonEngine.js).
 *
 * The engine is pure and side-effect free, so no DB, network, or mocks are
 * needed. Expected values match the worked example in carbonEngine.js.
 */
import { describe, test, expect } from '@jest/globals';
import {
  haversineKm,
  inferMainJourneyMode,
  getTransportFactor,
  getAccommodationFactor,
  roomsNeeded,
  activityDurationMultiplier,
  computeTripCarbon,
  computeGreenScore,
  ecoAlternativesForLeg,
  PARIS_DAILY_BUDGET_KG,
  UK_AVG_DAILY_TOURISM_KG,
  DEFAULT_FACTORS,
} from '../../src/services/carbonEngine.js';

describe('haversineKm', () => {
  test('London → Paris is ~344 km (±2 km)', () => {
    // London: 51.5074, -0.1278  |  Paris: 48.8566, 2.3522
    const km = haversineKm(51.5074, -0.1278, 48.8566, 2.3522);
    expect(km).toBeGreaterThan(342);
    expect(km).toBeLessThan(346);
  });

  test('returns 0 for same point and for null/NaN inputs', () => {
    expect(haversineKm(51.5, -0.12, 51.5, -0.12)).toBe(0);
    expect(haversineKm(null, 0, 0, 0)).toBe(0);
    expect(haversineKm(0, 0, NaN, 0)).toBe(0);
  });
});

describe('inferMainJourneyMode', () => {
  test('honours explicit preference when distance is feasible', () => {
    expect(inferMainJourneyMode(200, 'train')).toBe('train');
    expect(inferMainJourneyMode(400, 'bus')).toBe('bus');
  });

  test('upgrades preference to short-haul flight when >1500 km', () => {
    expect(inferMainJourneyMode(1800, 'train')).toBe('flight_short_haul');
    expect(inferMainJourneyMode(2000, 'car')).toBe('flight_short_haul');
  });

  test('infers walking for trips under 5 km when preference is mixed', () => {
    expect(inferMainJourneyMode(3, 'mixed')).toBe('walking');
  });

  test('infers train for 50–1000 km trips when preference is mixed', () => {
    expect(inferMainJourneyMode(200, 'mixed')).toBe('train');
    expect(inferMainJourneyMode(900, 'mixed')).toBe('train');
  });

  test('infers long-haul flight for >3700 km trips', () => {
    expect(inferMainJourneyMode(5000, 'mixed')).toBe('flight_long_haul');
  });
});

describe('factor lookups', () => {
  test('getTransportFactor returns the configured factor for a known mode', () => {
    expect(getTransportFactor('train_international')).toBe(
      DEFAULT_FACTORS.transport.train_international
    );
  });

  test('getTransportFactor falls back to car for an unknown mode', () => {
    expect(getTransportFactor('teleporter')).toBe(DEFAULT_FACTORS.transport.car);
  });

  test('getAccommodationFactor falls back to hotel_standard for an unknown type', () => {
    expect(getAccommodationFactor('space_station')).toBe(
      DEFAULT_FACTORS.accommodation.hotel_standard
    );
  });
});

describe('roomsNeeded (occupancy model)', () => {
  test('2 people in a standard hotel need 1 room', () => {
    expect(roomsNeeded('hotel_standard', 2)).toBe(1);
  });

  test('5 people in a hostel need 5 beds', () => {
    expect(roomsNeeded('hostel', 5)).toBe(5);
  });
});

describe('activityDurationMultiplier', () => {
  test('undefined / zero duration defaults to 1 (no weighting)', () => {
    expect(activityDurationMultiplier()).toBe(1);
    expect(activityDurationMultiplier(0)).toBe(1);
  });

  test('is sub-linear (sqrt) relative to the 2h baseline', () => {
    expect(activityDurationMultiplier(2)).toBe(1);
    // 8h should multiply by sqrt(8/2) = 2, not 4.
    expect(activityDurationMultiplier(8)).toBeCloseTo(2, 5);
  });
});

describe('computeGreenScore (benchmark anchors)', () => {
  test('zero emissions → score 100', () => {
    expect(computeGreenScore(0)).toBe(100);
  });

  test('Paris-aligned daily budget (6.6 kg) → score ~80', () => {
    expect(computeGreenScore(PARIS_DAILY_BUDGET_KG)).toBe(80);
  });

  test('UK average daily tourism (20 kg) → score ~50', () => {
    expect(computeGreenScore(UK_AVG_DAILY_TOURISM_KG)).toBe(50);
  });

  test('very high emissions (>2× UK avg) clamp to 0', () => {
    expect(computeGreenScore(80)).toBe(0);
  });
});

describe('computeTripCarbon — worked example (London→Paris, Eurostar, 2 pax, 4 days)', () => {
  const trip = {
    origin: 'London',
    destination: 'Paris',
    origin_geo: { latitude: 51.5074, longitude: -0.1278 },
    destination_geo: { latitude: 48.8566, longitude: 2.3522 },
    group_size: 2,
    accommodation_preference: 'hotel_standard',
    transport_preference: 'train',
    main_journey_mode: 'train_international', // Eurostar
    days: [
      // 4 days → 3 nights. Activities with no geo coords so local_transport = 0.
      { activities: [{ type: 'museum', duration_hours: 2 }, { type: 'cultural_site', duration_hours: 2 }] },
      { activities: [{ type: 'restaurant', duration_hours: 2 }, { type: 'cafe', duration_hours: 2 }] },
      { activities: [{ type: 'shopping', duration_hours: 2 }, { type: 'tour', duration_hours: 2 }] },
      { activities: [{ type: 'museum', duration_hours: 2 }, { type: 'restaurant', duration_hours: 2 }] },
    ],
  };

  const result = computeTripCarbon(trip);

  test('main journey picks train_international and is ~6.88 kg', () => {
    expect(result.main_journey.mode).toBe('train_international');
    expect(result.main_journey.emissions_kg).toBeGreaterThan(6.8);
    expect(result.main_journey.emissions_kg).toBeLessThan(7.0);
  });

  test('accommodation is 3 nights × 20.2 × 1 room = 60.6 kg', () => {
    expect(result.accommodation_kg).toBeCloseTo(60.6, 1);
    expect(result.rooms_used).toBe(1);
    expect(result.num_nights).toBe(3);
  });

  test('activities sum to 8 × base-factor × 1 × group_size (~32 kg)', () => {
    // 8 activities: museum(2) + cultural_site(2) + restaurant(3.5) + cafe(0.8) +
    //               shopping(1) + tour(3) + museum(2) + restaurant(3.5)
    //             = 17.8; × groupSize 2 = 35.6
    expect(result.activities_kg).toBeCloseTo(35.6, 1);
  });

  test('total + per-person-per-day are internally consistent', () => {
    const expectedTotal =
      result.main_journey.emissions_kg +
      result.local_transport_kg +
      result.accommodation_kg +
      result.activities_kg;
    expect(result.total_kg).toBeCloseTo(expectedTotal, 1);
    expect(result.per_person_per_day_kg).toBeCloseTo(result.total_kg / (4 * 2), 1);
  });
});

describe('ecoAlternativesForLeg', () => {
  test('returns zero-distance legs as empty array', () => {
    expect(ecoAlternativesForLeg('car', 0)).toEqual([]);
  });

  test('suggests lower-carbon options sorted by savings desc', () => {
    const alts = ecoAlternativesForLeg('car', 10, 1);
    expect(alts.length).toBeGreaterThan(0);
    // walking/bicycle (factor 0) should appear for a 10 km leg
    expect(alts.some((a) => a.mode === 'bicycle')).toBe(true);
    for (let i = 1; i < alts.length; i++) {
      expect(alts[i - 1].savings_kg).toBeGreaterThanOrEqual(alts[i].savings_kg);
    }
  });
});
