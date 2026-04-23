import { Router } from 'express';
import { differenceInDays } from 'date-fns';
import Trip from '../models/Trip.js';
import auth from '../middleware/auth.js';
import { tripGenerationLimiter } from '../middleware/rateLimiter.js';
import { asyncHandler, NotFoundError, ForbiddenError } from '../middleware/errorHandler.js';
import { validate, tripGenerateSchema, tripUpdateSchema } from '../utils/validators.js';
import { generateTrip, recalculateTrip } from '../services/itineraryService.js';
import { getEcoAlternatives, getBenchmarks } from '../services/carbonService.js';
import { buildPromptCacheKey } from '../services/geminiService.js';
import { cacheDelete } from '../services/cacheService.js';
import logger from '../utils/logger.js';

const router = Router();

router.post(
  '/generate',
  auth,
  tripGenerationLimiter,
  validate(tripGenerateSchema),
  asyncHandler(async (req, res) => {
    logger.info('Trip generation request', {
      userId: req.user.id,
      destination: req.body.destination,
      carbonBudget: req.body.carbon_budget_kg,
    });

    const tripData = await generateTrip(req.body);

    const trip = await Trip.create({
      userId: req.user.id,
      origin: tripData.origin,
      destination: tripData.destination,
      startDate: tripData.start_date,
      endDate: tripData.end_date,
      budget: tripData.budget,
      currency: tripData.currency,
      groupSize: tripData.group_size,
      interests: tripData.interests,
      travelStyle: tripData.travel_style,
      accommodationPreference: tripData.accommodation_preference,
      transportPreference: tripData.transport_preference,
      itinerary: tripData.itinerary,
      totalCarbonKg: tripData.total_carbon_kg,
      totalCost: tripData.total_cost,
      greenScore: tripData.green_score,
      carbonBudgetKg: tripData.carbon_budget_kg,
    });

    logger.info('Trip created', { tripId: trip.id });
    res.status(201).json({ trip });
  })
);

router.get(
  '/',
  auth,
  asyncHandler(async (req, res) => {
    const trips = await Trip.findByUserId(req.user.id);
    res.json({ trips });
  })
);

router.get(
  '/:id',
  auth,
  asyncHandler(async (req, res) => {
    const trip = await Trip.findById(req.params.id);
    if (!trip) throw new NotFoundError('Trip not found');
    if (trip.user_id !== req.user.id) throw new ForbiddenError('Access denied');
    res.json({ trip });
  })
);

router.put(
  '/:id',
  auth,
  validate(tripUpdateSchema),
  asyncHandler(async (req, res) => {
    const existing = await Trip.findById(req.params.id);
    if (!existing) throw new NotFoundError('Trip not found');
    if (existing.user_id !== req.user.id) throw new ForbiddenError('Access denied');

    const updated = await Trip.update(req.params.id, req.body);
    res.json({ trip: updated });
  })
);

// POST /:id/recalculate — body: { itinerary, persist? }. Returns fresh totals
// + breakdown; used by the client's live-edit mode.
router.post(
  '/:id/recalculate',
  auth,
  asyncHandler(async (req, res) => {
    const existing = await Trip.findById(req.params.id);
    if (!existing) throw new NotFoundError('Trip not found');
    if (existing.user_id !== req.user.id) throw new ForbiddenError('Access denied');

    const newItinerary = req.body.itinerary || existing.itinerary;
    const tripForCalc = {
      ...existing,
      start_date: existing.start_date,
      end_date: existing.end_date,
      group_size: existing.group_size,
      accommodation_preference: existing.accommodation_preference,
      transport_preference: existing.transport_preference,
      itinerary: newItinerary,
    };

    const result = await recalculateTrip(tripForCalc);

    let trip = existing;
    if (req.body.persist) {
      const mergedItinerary = {
        ...newItinerary,
        carbon_breakdown: result.carbon_breakdown,
        carbon_context: result.carbon_context,
      };
      trip = await Trip.update(req.params.id, {
        itinerary: mergedItinerary,
        total_carbon_kg: result.total_carbon_kg,
        total_cost: result.total_cost,
        green_score: result.green_score,
      });
    }

    res.json({
      trip,
      total_carbon_kg: result.total_carbon_kg,
      green_score: result.green_score,
      total_cost: result.total_cost,
      carbon_breakdown: result.carbon_breakdown,
      carbon_context: result.carbon_context,
    });
  })
);

// POST /:id/regenerate — "Retry with AI". Busts the Gemini cache so a prior
// demo fallback isn't replayed; the trip's original prefs are reused verbatim.
router.post(
  '/:id/regenerate',
  auth,
  tripGenerationLimiter,
  asyncHandler(async (req, res) => {
    const existing = await Trip.findById(req.params.id);
    if (!existing) throw new NotFoundError('Trip not found');
    if (existing.user_id !== req.user.id) throw new ForbiddenError('Access denied');

    const sourceData = {
      origin: existing.origin,
      destination: existing.destination,
      start_date: existing.start_date,
      end_date: existing.end_date,
      budget: existing.budget,
      currency: existing.currency,
      group_size: existing.group_size,
      interests: existing.interests,
      travel_style: existing.travel_style,
      accommodation_preference: existing.accommodation_preference,
      transport_preference: existing.transport_preference,
      carbon_budget_kg: existing.carbon_budget_kg,
    };

    // Bust the cached entry so the next call hits Gemini live.
    const numDays = differenceInDays(new Date(sourceData.end_date), new Date(sourceData.start_date)) + 1;
    const key = buildPromptCacheKey(sourceData, numDays);
    await cacheDelete(key);

    logger.info('Regenerating trip', { tripId: existing.id, userId: req.user.id });
    const tripData = await generateTrip(sourceData);

    const updated = await Trip.update(existing.id, {
      itinerary: tripData.itinerary,
      total_carbon_kg: tripData.total_carbon_kg,
      total_cost: tripData.total_cost,
      green_score: tripData.green_score,
      // Prior selections referenced the OLD options; clear them.
      selected_transport: null,
      selected_hotel: null,
    });

    res.json({ trip: updated, demo_mode: !!tripData.itinerary?.demo_mode });
  })
);

/**
 * PUT /:id/selections — persist transport/hotel choice and re-run the engine.
 * Body: { selected_transport?, selected_hotel? }. Omitted fields are left
 * untouched; explicit null clears a selection.
 */
router.put(
  '/:id/selections',
  auth,
  asyncHandler(async (req, res) => {
    const existing = await Trip.findById(req.params.id);
    if (!existing) throw new NotFoundError('Trip not found');
    if (existing.user_id !== req.user.id) throw new ForbiddenError('Access denied');

    // Stage the proposed selections in memory first so a bad payload can't
    // leave totals and selections out of sync.
    const pendingTransport = Object.prototype.hasOwnProperty.call(req.body, 'selected_transport')
      ? req.body.selected_transport
      : existing.selected_transport;
    const pendingHotel = Object.prototype.hasOwnProperty.call(req.body, 'selected_hotel')
      ? req.body.selected_hotel
      : existing.selected_hotel;

    const tripForCalc = {
      ...existing,
      selected_transport: pendingTransport,
      selected_hotel: pendingHotel,
    };
    const result = await recalculateTrip(tripForCalc);

    const mergedItinerary = {
      ...existing.itinerary,
      carbon_breakdown: result.carbon_breakdown,
      carbon_context: result.carbon_context,
    };

    const updateFields = {
      itinerary: mergedItinerary,
      total_carbon_kg: result.total_carbon_kg,
      total_cost: result.total_cost,
      green_score: result.green_score,
    };
    if (Object.prototype.hasOwnProperty.call(req.body, 'selected_transport')) {
      updateFields.selected_transport = req.body.selected_transport;
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'selected_hotel')) {
      updateFields.selected_hotel = req.body.selected_hotel;
    }

    const trip = await Trip.update(req.params.id, updateFields);
    logger.info('Trip selections updated', {
      tripId: trip.id,
      transport: pendingTransport?.mode || null,
      hotel: pendingHotel?.hotel_name || null,
    });

    res.json({
      trip,
      total_carbon_kg: result.total_carbon_kg,
      green_score: result.green_score,
      total_cost: result.total_cost,
      carbon_breakdown: result.carbon_breakdown,
      carbon_context: result.carbon_context,
    });
  })
);

// GET /eco-alternatives/lookup?mode=&distance_km=&group_size= — used by TripView swap cards.
router.get(
  '/eco-alternatives/lookup',
  auth,
  asyncHandler(async (req, res) => {
    const mode = req.query.mode || 'car';
    const distance = parseFloat(req.query.distance_km) || 0;
    const groupSize = parseInt(req.query.group_size, 10) || 1;
    const alts = await getEcoAlternatives(mode, distance, groupSize);
    res.json({ alternatives: alts, benchmarks: getBenchmarks() });
  })
);

router.delete(
  '/:id',
  auth,
  asyncHandler(async (req, res) => {
    const existing = await Trip.findById(req.params.id);
    if (!existing) throw new NotFoundError('Trip not found');
    if (existing.user_id !== req.user.id) throw new ForbiddenError('Access denied');

    await Trip.delete(req.params.id);
    res.json({ message: 'Trip deleted successfully' });
  })
);

export default router;
