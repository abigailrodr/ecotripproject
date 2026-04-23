import { query } from '../config/database.js';

class Trip {
  static async create({
    userId, destination, origin, startDate, endDate, budget, currency, groupSize,
    interests, travelStyle, accommodationPreference, transportPreference,
    itinerary, totalCarbonKg, totalCost, greenScore, carbonBudgetKg,
  }) {
    const result = await query(
      `INSERT INTO trips (
        user_id, destination, origin, start_date, end_date, budget, currency, group_size,
        interests, travel_style, accommodation_preference, transport_preference,
        itinerary, total_carbon_kg, total_cost, green_score, carbon_budget_kg
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      RETURNING *`,
      [
        userId, destination, origin || null, startDate, endDate, budget, currency || 'GBP', groupSize || 1,
        JSON.stringify(interests), travelStyle, accommodationPreference, transportPreference,
        JSON.stringify(itinerary), totalCarbonKg, totalCost, greenScore, carbonBudgetKg || null,
      ]
    );
    return result.rows[0];
  }

  static async findById(id) {
    const result = await query('SELECT * FROM trips WHERE id = $1', [id]);
    return result.rows[0] || null;
  }

  static async findByUserId(userId) {
    const result = await query(
      `SELECT id, destination, origin, start_date, end_date, budget, currency, group_size,
              total_carbon_kg, total_cost, green_score, carbon_budget_kg, created_at
       FROM trips WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return result.rows;
  }

  static async update(id, fields) {
    const allowed = [
      'destination', 'origin', 'start_date', 'end_date', 'budget', 'currency', 'group_size',
      'interests', 'travel_style', 'accommodation_preference',
      'transport_preference', 'itinerary', 'total_carbon_kg', 'total_cost', 'green_score',
      'carbon_budget_kg', 'is_public',
      // v3: explicit user-committed choices. JSONB blobs — see migration 008.
      'selected_transport', 'selected_hotel',
    ];
    // These columns are JSONB and need JSON.stringify() before being sent to pg.
    const jsonCols = new Set(['itinerary', 'interests', 'selected_transport', 'selected_hotel']);

    const setClauses = [];
    const values = [];
    let paramIndex = 1;

    for (const [key, value] of Object.entries(fields)) {
      if (allowed.includes(key)) {
        setClauses.push(`${key} = $${paramIndex++}`);
        // Nulls are passed through unwrapped so the column is cleared cleanly.
        values.push(jsonCols.has(key) && value !== null ? JSON.stringify(value) : value);
      }
    }

    if (setClauses.length === 0) return null;

    values.push(id);
    const result = await query(
      `UPDATE trips SET ${setClauses.join(', ')} WHERE id = $${paramIndex} RETURNING *`,
      values
    );
    return result.rows[0] || null;
  }

  static async delete(id) {
    const result = await query('DELETE FROM trips WHERE id = $1 RETURNING id', [id]);
    return result.rows[0] || null;
  }

  static async getCarbonBreakdown(userId) {
    const result = await query('SELECT itinerary FROM trips WHERE user_id = $1', [userId]);

    let main_journey = 0;
    let local_transport = 0;
    let accommodation = 0;
    let activities = 0;

    for (const row of result.rows) {
      const itinerary = row.itinerary;
      const cb = itinerary?.carbon_breakdown;
      if (cb) {
        // v2 breakdown has main_journey; fall back to legacy `transport` if absent.
        if (cb.main_journey?.emissions_kg != null) {
          main_journey += Number(cb.main_journey.emissions_kg) || 0;
          local_transport += Number(cb.local_transport) || 0;
        } else {
          local_transport += Number(cb.transport) || 0;
        }
        accommodation += Number(cb.accommodation) || 0;
        activities += Number(cb.activities) || 0;
      }
    }

    return {
      main_journey,
      local_transport,
      transport: main_journey + local_transport,
      accommodation,
      activities,
    };
  }

  static async getRecentByUserId(userId, limit = 5) {
    const result = await query(
      `SELECT id, destination, origin, start_date, end_date, budget, currency, group_size,
              total_carbon_kg, total_cost, green_score, carbon_budget_kg, created_at
       FROM trips WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, limit]
    );
    return result.rows;
  }
}

export default Trip;
