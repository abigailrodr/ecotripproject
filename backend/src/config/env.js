import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, '../../.env') });

const INSECURE_JWT_DEFAULT = 'fallback-secret-change-me';
const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET || INSECURE_JWT_DEFAULT;

// Refuse to boot in production with a missing / default JWT secret.
// Tokens signed with a known string are trivially forgeable, so this must
// be a hard failure rather than a silent warning. In development we still
// allow the default but loudly warn so the dev notices.
if (nodeEnv === 'production' && (!process.env.JWT_SECRET || jwtSecret === INSECURE_JWT_DEFAULT)) {
  // eslint-disable-next-line no-console
  console.error('[env] FATAL: JWT_SECRET must be set to a strong value in production.');
  process.exit(1);
}
if (jwtSecret === INSECURE_JWT_DEFAULT) {
  // eslint-disable-next-line no-console
  console.warn('[env] WARNING: using the default JWT secret. Set JWT_SECRET before deploying.');
}

const env = {
  port: parseInt(process.env.PORT, 10) || 8001,
  nodeEnv,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 5432,
    name: process.env.DB_NAME || 'ecotrip',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
  },
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || '',
  googlePlacesApiKey: process.env.GOOGLE_PLACES_API_KEY || '',
  // Comma-separated list of allowed origins. A single value is kept as a
  // string so the 'cors' package treats it as an exact match; multiple
  // values are split into an array which 'cors' handles natively. This
  // lets us allow both the Vite dev server (5174) and the preview/
  // production build server (4173) without redeploying.
  corsOrigin: (() => {
    const raw = process.env.CORS_ORIGIN || 'http://localhost:5174';
    const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
    return list.length > 1 ? list : list[0];
  })(),
};

export default env;
