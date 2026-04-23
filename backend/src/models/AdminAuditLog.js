import { query } from '../config/database.js';

/**
 * Audit log for privileged admin actions.
 *
 * - admin_user_id uses ON DELETE SET NULL so rows survive when the admin
 *   user is deleted (CASCADE would remove the audit trail with the user).
 * - admin_email_snapshot is set at insert time so actions stay attributable
 *   after admin_user_id is nulled.
 * - getRecent uses LEFT JOIN so entries are not dropped when the admin row is gone.
 */
class AdminAuditLog {
  static async create({ adminUserId, adminEmail, action, targetResource, targetId, details, ipAddress, userAgent }) {
    const result = await query(
      `INSERT INTO admin_audit_log
         (admin_user_id, admin_email_snapshot, action, target_resource, target_id, details, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [adminUserId, adminEmail || null, action, targetResource, targetId, JSON.stringify(details), ipAddress, userAgent]
    );
    return result.rows[0];
  }

  static async findByAdmin(adminUserId, limit = 50) {
    const result = await query(
      'SELECT * FROM admin_audit_log WHERE admin_user_id = $1 ORDER BY created_at DESC LIMIT $2',
      [adminUserId, limit]
    );
    return result.rows;
  }

  static async getRecent(limit = 100) {
    const result = await query(
      `SELECT a.*,
              COALESCE(u.name, a.admin_email_snapshot, '[deleted admin]') AS admin_name
       FROM admin_audit_log a
       LEFT JOIN users u ON a.admin_user_id = u.id
       ORDER BY a.created_at DESC LIMIT $1`,
      [limit]
    );
    return result.rows;
  }
}

export default AdminAuditLog;
