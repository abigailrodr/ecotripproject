-- Idempotent patch for existing databases where earlier migrations were partial.
-- Add missing columns to expenses (currency) and trips (origin, group_size, carbon_budget_kg).

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS currency VARCHAR(3) DEFAULT 'GBP';

ALTER TABLE trips ADD COLUMN IF NOT EXISTS origin VARCHAR(200);
ALTER TABLE trips ADD COLUMN IF NOT EXISTS group_size INTEGER DEFAULT 1;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS carbon_budget_kg DECIMAL(10, 2);
ALTER TABLE trips ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_trips_is_public ON trips(is_public) WHERE is_public = true;
