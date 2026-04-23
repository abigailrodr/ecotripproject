import { Router } from 'express';
import { query } from '../config/database.js';
import Trip from '../models/Trip.js';
import auth from '../middleware/auth.js';
import { asyncHandler, NotFoundError, ForbiddenError } from '../middleware/errorHandler.js';
import { validate, expenseSchema } from '../utils/validators.js';

const router = Router();

router.get(
  '/:tripId',
  auth,
  asyncHandler(async (req, res) => {
    const trip = await Trip.findById(req.params.tripId);
    if (!trip) throw new NotFoundError('Trip not found');
    if (trip.user_id !== req.user.id) throw new ForbiddenError('Access denied');

    const result = await query(
      'SELECT * FROM expenses WHERE trip_id = $1 ORDER BY expense_date DESC, created_at DESC',
      [req.params.tripId]
    );

    res.json({ expenses: result.rows });
  })
);

router.post(
  '/',
  auth,
  validate(expenseSchema),
  asyncHandler(async (req, res) => {
    const { trip_id, category, description, amount, currency, expense_date } = req.body;

    const trip = await Trip.findById(trip_id);
    if (!trip) throw new NotFoundError('Trip not found');
    if (trip.user_id !== req.user.id) throw new ForbiddenError('Access denied');

    const result = await query(
      `INSERT INTO expenses (trip_id, category, description, amount, currency, expense_date)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [trip_id, category, description || '', amount, currency || trip.currency || 'GBP', expense_date]
    );

    res.status(201).json({ expense: result.rows[0] });
  })
);

router.delete(
  '/:id',
  auth,
  asyncHandler(async (req, res) => {
    const expenseResult = await query('SELECT e.*, t.user_id FROM expenses e JOIN trips t ON e.trip_id = t.id WHERE e.id = $1', [req.params.id]);
    if (expenseResult.rows.length === 0) throw new NotFoundError('Expense not found');
    if (expenseResult.rows[0].user_id !== req.user.id) throw new ForbiddenError('Access denied');

    await query('DELETE FROM expenses WHERE id = $1', [req.params.id]);
    res.json({ message: 'Expense deleted successfully' });
  })
);

export default router;
