import pg from 'pg';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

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

const emissionFactors = [
  // Transport (kg CO₂e per passenger-km)
  { category: 'transport', sub_category: 'flight_short_haul', factor: 0.175, unit: 'kg CO2e/passenger-km', description: 'Short-haul flight <3700km, economy' },
  { category: 'transport', sub_category: 'flight_long_haul', factor: 0.117, unit: 'kg CO2e/passenger-km', description: 'Long-haul flight >3700km, economy' },
  { category: 'transport', sub_category: 'flight_domestic', factor: 0.175, unit: 'kg CO2e/passenger-km', description: 'Domestic flight' },
  { category: 'transport', sub_category: 'train_national', factor: 0.035, unit: 'kg CO2e/passenger-km', description: 'National rail' },
  { category: 'transport', sub_category: 'train_international', factor: 0.005, unit: 'kg CO2e/passenger-km', description: 'International rail e.g. Eurostar' },
  { category: 'transport', sub_category: 'train_light_rail', factor: 0.030, unit: 'kg CO2e/passenger-km', description: 'Light rail/tram' },
  { category: 'transport', sub_category: 'train_underground', factor: 0.028, unit: 'kg CO2e/passenger-km', description: 'Underground/Metro' },
  { category: 'transport', sub_category: 'bus_local', factor: 0.101, unit: 'kg CO2e/passenger-km', description: 'Local bus' },
  { category: 'transport', sub_category: 'bus_coach', factor: 0.027, unit: 'kg CO2e/passenger-km', description: 'Coach' },
  { category: 'transport', sub_category: 'car_average', factor: 0.168, unit: 'kg CO2e/passenger-km', description: 'Average car, all fuels' },
  { category: 'transport', sub_category: 'car_small', factor: 0.139, unit: 'kg CO2e/passenger-km', description: 'Small petrol car' },
  { category: 'transport', sub_category: 'car_medium', factor: 0.168, unit: 'kg CO2e/passenger-km', description: 'Medium petrol car' },
  { category: 'transport', sub_category: 'car_large', factor: 0.205, unit: 'kg CO2e/passenger-km', description: 'Large petrol car' },
  { category: 'transport', sub_category: 'car_electric', factor: 0.039, unit: 'kg CO2e/passenger-km', description: 'Battery electric vehicle' },
  { category: 'transport', sub_category: 'taxi_regular', factor: 0.208, unit: 'kg CO2e/passenger-km', description: 'Regular taxi' },
  { category: 'transport', sub_category: 'taxi_black_cab', factor: 0.222, unit: 'kg CO2e/passenger-km', description: 'Black cab' },
  { category: 'transport', sub_category: 'motorcycle_small', factor: 0.083, unit: 'kg CO2e/passenger-km', description: 'Small motorcycle' },
  { category: 'transport', sub_category: 'motorcycle_large', factor: 0.133, unit: 'kg CO2e/passenger-km', description: 'Large motorcycle' },
  { category: 'transport', sub_category: 'ferry_foot', factor: 0.019, unit: 'kg CO2e/passenger-km', description: 'Ferry foot passenger' },
  { category: 'transport', sub_category: 'ferry_car', factor: 0.129, unit: 'kg CO2e/passenger-km', description: 'Ferry car passenger' },
  { category: 'transport', sub_category: 'bicycle', factor: 0.0, unit: 'kg CO2e/passenger-km', description: 'Bicycle' },
  { category: 'transport', sub_category: 'walking', factor: 0.0, unit: 'kg CO2e/passenger-km', description: 'Walking' },

  // Accommodation (kg CO₂e per night)
  { category: 'accommodation', sub_category: 'hotel_budget', factor: 14.8, unit: 'kg CO2e/night', description: '1-3 star hotel' },
  { category: 'accommodation', sub_category: 'hotel_standard', factor: 20.2, unit: 'kg CO2e/night', description: '3-4 star hotel' },
  { category: 'accommodation', sub_category: 'hotel_luxury', factor: 34.1, unit: 'kg CO2e/night', description: '5 star hotel' },
  { category: 'accommodation', sub_category: 'hostel', factor: 8.2, unit: 'kg CO2e/night', description: 'Hostel' },
  { category: 'accommodation', sub_category: 'eco_lodge', factor: 4.8, unit: 'kg CO2e/night', description: 'Eco lodge' },
  { category: 'accommodation', sub_category: 'airbnb', factor: 12.0, unit: 'kg CO2e/night', description: 'Airbnb / vacation rental' },
  { category: 'accommodation', sub_category: 'camping', factor: 2.3, unit: 'kg CO2e/night', description: 'Camping' },

  // Activities (kg CO₂e per visit)
  { category: 'activity', sub_category: 'museum_indoor', factor: 2.0, unit: 'kg CO2e/visit', description: 'Indoor museum or gallery' },
  { category: 'activity', sub_category: 'outdoor_activity', factor: 0.5, unit: 'kg CO2e/visit', description: 'Outdoor activity' },
  { category: 'activity', sub_category: 'restaurant_meal', factor: 3.5, unit: 'kg CO2e/visit', description: 'Restaurant meal' },
  { category: 'activity', sub_category: 'fast_food_meal', factor: 2.1, unit: 'kg CO2e/visit', description: 'Fast food meal' },
  { category: 'activity', sub_category: 'cafe_snack', factor: 0.8, unit: 'kg CO2e/visit', description: 'Café snack' },
  { category: 'activity', sub_category: 'shopping_mall', factor: 1.0, unit: 'kg CO2e/visit', description: 'Shopping mall visit' },
  { category: 'activity', sub_category: 'entertainment_venue', factor: 1.5, unit: 'kg CO2e/visit', description: 'Entertainment venue' },
  { category: 'activity', sub_category: 'theme_park', factor: 8.5, unit: 'kg CO2e/visit', description: 'Theme park' },
  { category: 'activity', sub_category: 'spa_wellness', factor: 4.2, unit: 'kg CO2e/visit', description: 'Spa and wellness' },
  { category: 'activity', sub_category: 'water_sports', factor: 6.5, unit: 'kg CO2e/visit', description: 'Water sports' },
  { category: 'activity', sub_category: 'tour_guided', factor: 3.0, unit: 'kg CO2e/visit', description: 'Guided tour' },
];

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Seed emission factors
    console.log('Seeding emission factors...');
    for (const ef of emissionFactors) {
      await client.query(
        `INSERT INTO emission_factors (category, sub_category, factor_kg_per_unit, unit, source, description)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (category, sub_category)
         DO UPDATE SET factor_kg_per_unit = $3, unit = $4, source = $5, description = $6`,
        [ef.category, ef.sub_category, ef.factor, ef.unit, 'DEFRA 2025', ef.description]
      );
    }
    console.log(`  ✓ ${emissionFactors.length} emission factors seeded`);

    // Seed admin user
    console.log('Seeding users...');
    const adminHash = await bcrypt.hash('Admin123!', 12);
    await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET password_hash = $3, role = $4`,
      ['Admin', 'admin@ecotrip.com', adminHash, 'admin']
    );
    console.log('  ✓ Admin user seeded (admin@ecotrip.com / Admin123!)');

    // Seed test user
    const testHash = await bcrypt.hash('Test123!', 12);
    await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET password_hash = $3, role = $4`,
      ['Test User', 'test@example.com', testHash, 'user']
    );
    console.log('  ✓ Test user seeded (test@example.com / Test123!)');

    await client.query('COMMIT');
    console.log('\nSeed completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seed failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
