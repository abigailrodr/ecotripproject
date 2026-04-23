-- 008_trip_selections.sql
--
-- Adds two columns to `trips` that capture the user's committed choice of
-- main-journey transport and accommodation. Both default to NULL; when NULL,
-- the carbon engine continues to infer a mode from the preference dropdowns
-- (legacy behaviour, so existing rows keep working).
--
-- These columns are JSONB rather than foreign keys because:
--   * Transport options are AI-generated on-the-fly and aren't persisted
--     as rows anywhere — storing the picked option inline is simpler than
--     spinning up a second table.
--   * Hotel options are likewise part of the itinerary JSONB blob; pulling
--     the chosen hotel out into its own column gives us a single, stable
--     place to read from at recalc time without walking the itinerary.

ALTER TABLE trips
  ADD COLUMN IF NOT EXISTS selected_transport JSONB,
  ADD COLUMN IF NOT EXISTS selected_hotel JSONB;
