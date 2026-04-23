import { query } from '../config/database.js';
import logger from '../utils/logger.js';

// Postgres api_cache: namespaced keys, JSON values, per-row TTL (Geocode, Places, Gemini).

export async function cacheGet(key) {
  try {
    const result = await query(
      'SELECT value FROM api_cache WHERE cache_key = $1 AND expires_at > NOW()',
      [key]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0].value;
  } catch (err) {
    logger.warn('cacheGet failed', { key, error: err.message });
    return null;
  }
}

export async function cacheSet(key, value, ttlSeconds = 60 * 60 * 24 * 7) {
  try {
    await query(
      `INSERT INTO api_cache (cache_key, value, expires_at)
       VALUES ($1, $2, NOW() + ($3 || ' seconds')::INTERVAL)
       ON CONFLICT (cache_key)
       DO UPDATE SET value = $2, expires_at = NOW() + ($3 || ' seconds')::INTERVAL`,
      [key, JSON.stringify(value), String(ttlSeconds)]
    );
  } catch (err) {
    logger.warn('cacheSet failed', { key, error: err.message });
  }
}

/** Wrap an async function with read-through caching. */
export async function cached(key, ttlSeconds, loader) {
  const hit = await cacheGet(key);
  if (hit != null) return hit;
  const value = await loader();
  if (value != null) await cacheSet(key, value, ttlSeconds);
  return value;
}

/** Remove a single entry (used e.g. to force a fresh Gemini call). */
export async function cacheDelete(key) {
  try {
    await query('DELETE FROM api_cache WHERE cache_key = $1', [key]);
  } catch (err) {
    logger.warn('cacheDelete failed', { key, error: err.message });
  }
}

/** Prune expired rows; call occasionally (e.g. on startup). */
export async function cachePrune() {
  try {
    const r = await query('DELETE FROM api_cache WHERE expires_at < NOW()');
    if (r.rowCount > 0) logger.info(`Cache pruned ${r.rowCount} expired entries`);
  } catch (err) {
    logger.warn('cachePrune failed', { error: err.message });
  }
}
