import { query } from '../config/database.js';

class EmissionFactor {
  static async findByCategory(category) {
    const result = await query(
      'SELECT * FROM emission_factors WHERE category = $1 AND is_active = true ORDER BY sub_category',
      [category]
    );
    return result.rows;
  }

  static async findByCategoryAndSub(category, subCategory) {
    const result = await query(
      'SELECT * FROM emission_factors WHERE category = $1 AND sub_category = $2 AND is_active = true',
      [category, subCategory]
    );
    return result.rows[0] || null;
  }

  static async getAll() {
    const result = await query(
      'SELECT * FROM emission_factors ORDER BY category, sub_category'
    );
    return result.rows;
  }

  static async update(id, { factorKgPerUnit, description }) {
    const fields = [];
    const values = [];
    let paramIndex = 1;

    if (factorKgPerUnit !== undefined) {
      fields.push(`factor_kg_per_unit = $${paramIndex++}`);
      values.push(factorKgPerUnit);
    }
    if (description !== undefined) {
      fields.push(`description = $${paramIndex++}`);
      values.push(description);
    }

    if (fields.length === 0) return null;

    values.push(id);
    const result = await query(
      `UPDATE emission_factors SET ${fields.join(', ')} WHERE id = $${paramIndex} RETURNING *`,
      values
    );
    return result.rows[0] || null;
  }
}

export default EmissionFactor;
