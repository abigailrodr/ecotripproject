import { Router } from 'express';
import User from '../models/User.js';
import Trip from '../models/Trip.js';
import auth from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { query } from '../config/database.js';

const router = Router();

/**
 * Public platform stats for landing page impact counter.
 * Returns real aggregate numbers (no PII). Safe to cache at edge.
 */
/**
 * Public platform stats for landing page impact counter.
 * Returns real aggregate numbers (no PII). Safe to cache at edge.
 */
router.get(
  '/public',
  asyncHandler(async (_req, res) => {
    const { rows } = await query(`
      SELECT
        (SELECT COUNT(*)::int FROM users)                                  AS users,
        (SELECT COUNT(*)::int FROM trips)                                  AS trips,
        COALESCE((SELECT SUM(total_carbon_kg)::float FROM trips), 0)       AS total_carbon_kg,
        COALESCE((SELECT AVG(green_score)::float FROM trips WHERE green_score IS NOT NULL), 0) AS avg_green_score,
        (SELECT COUNT(DISTINCT destination)::int FROM trips)               AS destinations
    `);
    const r = rows[0] || {};
    res.json({
      users: r.users || 0,
      trips: r.trips || 0,
      total_carbon_kg: Math.round((r.total_carbon_kg || 0) * 10) / 10,
      avg_green_score: Math.round(r.avg_green_score || 0),
      destinations: r.destinations || 0,
    });
  })
);

router.get(
  '/dashboard',
  auth,
  asyncHandler(async (req, res) => {
    const stats = await User.getStats(req.user.id);
    const carbonBreakdown = await Trip.getCarbonBreakdown(req.user.id);
    const recentTrips = await Trip.getRecentByUserId(req.user.id, 5);

    res.json({
      total_trips: stats.total_trips,
      total_carbon_kg: parseFloat(stats.total_carbon_kg) || 0,
      total_spent: parseFloat(stats.total_spent) || 0,
      avg_green_score: stats.avg_green_score || 0,
      carbon_breakdown: carbonBreakdown,
      recent_trips: recentTrips,
    });
  })
);

export default router;
