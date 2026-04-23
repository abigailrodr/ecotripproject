import { readFileSync, readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import pg from 'pg';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, '../../.env') });

const { Pool } = pg;

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT, 10) || 5432,
  database: process.env.DB_NAME || 'ecotrip',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
});

async function migrate() {
  const client = await pool.connect();
  try {
    // Ensure tracking table exists so migrations become idempotent per-file.
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Backfill: if the old tables (users, trips, ...) already exist but nothing
    // is recorded in schema_migrations, assume legacy migrations 001-005 are
    // already applied so we don't re-run them.
    const recorded = await client.query('SELECT COUNT(*)::int AS n FROM schema_migrations');
    if (recorded.rows[0].n === 0) {
      const tablesExist = await client.query(`
        SELECT COUNT(*)::int AS n
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN ('users', 'trips', 'emission_factors', 'admin_audit_log', 'expenses')
      `);
      if (tablesExist.rows[0].n === 5) {
        const legacy = ['001_create_users.sql', '002_create_trips.sql', '003_create_emission_factors.sql', '004_create_admin_audit_log.sql', '005_create_expenses.sql'];
        for (const f of legacy) {
          await client.query('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING', [f]);
        }
        console.log(`Backfilled ${legacy.length} legacy migrations into schema_migrations.`);
      }
    }

    const applied = new Set(
      (await client.query('SELECT filename FROM schema_migrations')).rows.map((r) => r.filename)
    );

    const migrationsDir = join(__dirname, 'migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const pending = files.filter((f) => !applied.has(f));

    if (pending.length === 0) {
      console.log('No pending migrations. Database is up to date.');
      return;
    }

    console.log(`Running ${pending.length} pending migration(s)...`);

    for (const file of pending) {
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      console.log(`  Running: ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`  ✓ ${file} applied`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err.message}`);
      }
    }

    console.log('\nAll migrations completed successfully.');
  } catch (err) {
    console.error('Migration failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
