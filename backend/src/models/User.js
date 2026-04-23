import { query } from '../config/database.js';

class User {
  static async findByEmail(email) {
    const result = await query('SELECT * FROM users WHERE email = $1', [email]);
    return result.rows[0] || null;
  }

  static async findById(id) {
    const result = await query(
      'SELECT id, name, email, role, is_active, created_at, updated_at FROM users WHERE id = $1',
      [id]
    );
    return result.rows[0] || null;
  }

  static async create({ name, email, passwordHash, role = 'user' }) {
    const result = await query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role, is_active, created_at`,
      [name, email, passwordHash, role]
    );
    return result.rows[0];
  }

  static async update(id, { name, email }) {
    const fields = [];
    const values = [];
    let paramIndex = 1;

    if (name !== undefined) {
      fields.push(`name = $${paramIndex++}`);
      values.push(name);
    }
    if (email !== undefined) {
      fields.push(`email = $${paramIndex++}`);
      values.push(email);
    }

    if (fields.length === 0) return null;

    values.push(id);
    const result = await query(
      `UPDATE users SET ${fields.join(', ')} WHERE id = $${paramIndex}
       RETURNING id, name, email, role, is_active, created_at, updated_at`,
      values
    );
    return result.rows[0] || null;
  }

  static async updatePassword(id, passwordHash) {
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, id]);
  }

  static async setActive(id, isActive) {
    const result = await query(
      'UPDATE users SET is_active = $1 WHERE id = $2 RETURNING id, name, email, role, is_active',
      [isActive, id]
    );
    return result.rows[0] || null;
  }

  static async getAll() {
    const result = await query(
      'SELECT id, name, email, role, is_active, created_at FROM users ORDER BY created_at DESC'
    );
    return result.rows;
  }

  static async getStats(userId) {
    // `total_spent` is intentionally sourced from the expense tracker
    // (`expenses.amount`) rather than the AI-estimated `trips.total_cost`.
    // Rationale: the dashboard should reflect what the user has actually
    // spent according to their own logged receipts, not a projection.
    // A LEFT JOIN + FILTER keeps the trip count accurate even when a trip
    // has zero expenses recorded against it.
    const result = await query(
      `SELECT
        COUNT(*)::int AS total_trips,
        COALESCE(SUM(total_carbon_kg), 0)::float AS total_carbon_kg,
        COALESCE(AVG(green_score), 0)::int AS avg_green_score,
        (
          SELECT COALESCE(SUM(e.amount), 0)::float
          FROM expenses e
          JOIN trips t2 ON t2.id = e.trip_id
          WHERE t2.user_id = $1
        ) AS total_spent
       FROM trips
       WHERE user_id = $1`,
      [userId]
    );
    return result.rows[0];
  }
}

export default User;
