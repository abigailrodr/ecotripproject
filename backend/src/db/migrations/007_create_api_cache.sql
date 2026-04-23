-- Generic key/value cache for external API responses (geocoding, place photos, etc.).
-- Reduces Google Places + Gemini cost and speeds up repeat requests.

CREATE TABLE IF NOT EXISTS api_cache (
  cache_key VARCHAR(500) PRIMARY KEY,
  value JSONB NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_api_cache_expires ON api_cache(expires_at);
