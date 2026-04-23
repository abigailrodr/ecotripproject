/**
 * Integration tests for the Express HTTP layer.
 *
 * These run the real app.js pipeline (helmet, cors, json parser, rate
 * limiter, route handler, Joi validator, error handler) end-to-end via
 * supertest. The only thing stubbed is the User model, so no Postgres
 * instance is required. The bcrypt hashing and jsonwebtoken signing are
 * intentionally NOT stubbed — the register→login round-trip exercises
 * the real crypto path.
 *
 * ESM note: jest.unstable_mockModule MUST be called before the dynamic
 * import of app.js so the mock factory is in place when User.js is
 * transitively imported via routes/auth.js and middleware/auth.js.
 */
import { jest, describe, test, expect, beforeEach, beforeAll } from '@jest/globals';

// --- Mock the User model with an in-memory store -----------------------------
const userStore = {
  rows: [],
  nextId: 1,
  reset() {
    this.rows = [];
    this.nextId = 1;
  },
};

jest.unstable_mockModule('../../src/models/User.js', () => ({
  default: {
    findByEmail: jest.fn(async (email) =>
      userStore.rows.find((u) => u.email === email) || null
    ),
    findById: jest.fn(async (id) => {
      const u = userStore.rows.find((u) => u.id === id);
      if (!u) return null;
      // auth middleware expects fields minus password_hash
      const { password_hash, ...safe } = u;
      return safe;
    }),
    create: jest.fn(async ({ name, email, passwordHash, role = 'user' }) => {
      const row = {
        id: userStore.nextId++,
        name,
        email,
        password_hash: passwordHash,
        role,
        is_active: true,
        created_at: new Date().toISOString(),
      };
      userStore.rows.push(row);
      // User.create returns the row minus the password_hash per the real model
      const { password_hash, ...safe } = row;
      return safe;
    }),
  },
}));

// --- Dynamic imports (after the mock registration) ---------------------------
let app;
let request;

beforeAll(async () => {
  ({ default: app } = await import('../../src/app.js'));
  request = (await import('supertest')).default;
});

beforeEach(() => {
  userStore.reset();
});

describe('GET /api/health', () => {
  test('returns 200 with status ok and an ISO timestamp', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(Date.parse(res.body.timestamp)).not.toBeNaN();
  });
});

describe('POST /api/auth/register validation', () => {
  test('rejects a weak password with 400 and a helpful details message', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Abi', email: 'abi@example.com', password: 'weak' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Validation failed');
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(res.body.details.join(' ')).toMatch(/8 characters|uppercase|lowercase|number/i);
  });
});

describe('POST /api/auth/register then POST /api/auth/login', () => {
  test('round-trips: register issues a JWT, then login returns the same user', async () => {
    const credentials = {
      name: 'Abi Test',
      email: 'abi.roundtrip@example.com',
      password: 'StrongPass1',
    };

    const registerRes = await request(app)
      .post('/api/auth/register')
      .send(credentials);

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.access_token).toEqual(expect.any(String));
    expect(registerRes.body.user).toMatchObject({
      name: 'Abi Test',
      email: 'abi.roundtrip@example.com',
      role: 'user',
    });

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: credentials.password });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.access_token).toEqual(expect.any(String));
    expect(loginRes.body.user.email).toBe(credentials.email);
  });
});

describe('GET /api/auth/me (auth middleware)', () => {
  test('returns 401 when no Authorization header is provided', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/token/i);
  });
});
