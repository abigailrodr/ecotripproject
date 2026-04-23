# EcoTrip

AI-driven travel planner that generates day-by-day itineraries with transparent carbon-footprint estimation, interactive editing, budget and expense tracking, and eco-alternative suggestions.

Final-year 
Computer Science project.

---

## Table of contents

1. [Overview](#overview)
2. [Key features](#key-features)
3. [Technology stack](#technology-stack)
4. [Project structure](#project-structure)
5. [Prerequisites](#prerequisites)
6. [Getting started](#getting-started)
7. [Environment variables](#environment-variables)
8. [Running the app](#running-the-app)
9. [Seeded accounts](#seeded-accounts)
10. [Carbon model](#carbon-model)
11. [API surface](#api-surface)
12. [Architectural decisions](#architectural-decisions)
13. [Security notes](#security-notes)
14. [Troubleshooting](#troubleshooting)

---

## Overview

EcoTrip combines a large-language-model itinerary planner (Google Gemini) with a deterministic carbon-footprint engine grounded in UK DEFRA / DESNZ conversion factors. The goal is a single interface where a traveller can:

1. Describe a trip (origin, destination, dates, budget, interests).
2. Receive an editable day-by-day itinerary enriched with real Google Places data.
3. See a per-trip carbon total, a **green score**, and benchmarks against the Paris-aligned budget and the UK tourism average.
4. Choose an actual main-journey transport option (train / coach / flight …) and an actual hotel from AI-generated options; each choice is priced in CO₂ and recomputes the total on commit.
5. Track real expenses against a user-settable budget limit.
6. Swap high-carbon activities for lower-carbon alternatives with one click.
7. Administrators can edit emission factors and manage users with full audit logging.

## Key features

- **Decision-support carbon model** — user-committed choices (hotel, main transport) always win over inferred defaults; everything is traceable on the Methodology page.
- **Interactive itinerary editor** — drag, edit, or delete activities; carbon recomputes live on the client, then persists on Save.
- **Expense tracker with budget limit** — set a spend cap on any trip; a banner warns when you cross it and a toast fires the moment an expense tips you over.
- **Real Google Places integration** — autocomplete for origin/destination, enriched photos, websites and map links for activities and hotels, all proxied through the backend so the Places API key never reaches the browser.
- **Admin console** — role-based UI for editing DEFRA/DESNZ factors and activating/deactivating users; every mutation is written to an audit log.
- **Full dark-mode theming**, React error boundary with route-level reset, and a responsive shadcn-based UI.

## Technology stack

**Backend**

- Node.js 18+ / Express 4
- PostgreSQL 14+ with raw `pg`, JSONB for itineraries and selections
- JWT auth, bcrypt (12 rounds), Helmet, CORS, Joi validation
- `express-rate-limit` with per-endpoint ceilings for auth, trip generation and recalculation
- Winston structured logging
- `@google/generative-ai` (Gemini 2.5 Flash family with model-ladder fallback)
- `@googlemaps/google-maps-services-js` (Places Autocomplete, Text Search, Details, Photos)
- In-DB key/value cache (`api_cache` table) in front of every external API call

**Frontend**

- React 18 + Vite 6
- React Router 7
- Tailwind CSS 3 with custom design tokens and dark mode
- shadcn-style primitives on top of Radix UI
- Recharts for analytics; React-Leaflet for maps; sonner for toasts
- Shared carbon engine (mirror of the backend) for live client-side recomputation
- jsPDF for trip export

## Project structure

```
ecotrip/
├── backend/
│   ├── src/
│   │   ├── app.js                 Express app (helmet, cors, routes)
│   │   ├── server.js              Bootstraps HTTP server + graceful shutdown
│   │   ├── config/                env.js, database.js
│   │   ├── db/
│   │   │   ├── migrate.js         Idempotent migration runner (schema_migrations)
│   │   │   ├── seed.js            Default admin + emission factors
│   │   │   └── migrations/*.sql   001…008
│   │   ├── middleware/            auth, adminAuth, rateLimiter, errorHandler
│   │   ├── models/                User, Trip, Expense, EmissionFactor, AdminAuditLog
│   │   ├── routes/                auth, trips, expenses, stats, places, emissions, admin
│   │   ├── services/              carbonEngine, carbonService, geminiService,
│   │   │                          googlePlacesService, itineraryService, cacheService
│   │   └── utils/                 jwt, password, validators (Joi), logger
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── App.jsx                Routes, AuthProvider, Navbar, ErrorBoundary
│   │   ├── pages/                 LandingPage, AuthPage, Dashboard, TripPlanner,
│   │   │                          TripView, Analytics, ProfilePage, Methodology,
│   │   │                          AdminPage
│   │   ├── components/            ErrorBoundary, ItineraryEditor,
│   │   │                          PlacesAutocomplete, ui/ (shadcn)
│   │   ├── hooks/useTheme.js
│   │   ├── lib/carbonEngine.js    Mirror of backend engine for live updates
│   │   ├── lib/utils.js           cn, formatCost, resolveImageUrl, safeUrl
│   │   └── services/api.js        Axios instance with auth interceptors
│   └── package.json
├── start.sh                       Interactive installer / instructions
└── README.md                      This file
```

## Prerequisites

- **Node.js** 18 or later (`node --version`)
- **npm** 9 or later (bundled with Node)
- **PostgreSQL** 14 or later (`psql --version`)
- A **Google Gemini API key** — <https://aistudio.google.com/apikey>
- A **Google Cloud API key** with Places API enabled — <https://console.cloud.google.com/apis/library/places-backend.googleapis.com>

## Getting started

### 1. Clone and install

```bash
git clone <repo-url> ecotripproject
cd ecotripproject/ecotrip
bash start.sh        # copies .env.example files and installs deps
```

### 2. Create the database

```bash
createdb ecotrip
```

### 3. Configure environment

Edit `backend/.env` and fill in the values (see [Environment variables](#environment-variables)). `frontend/.env` only needs `VITE_BACKEND_URL` (defaults to `http://localhost:8001`).

### 4. Run migrations and seed

```bash
cd backend
npm run setup        # runs migrate + seed
```

The seed creates the default admin account (credentials in [Seeded accounts](#seeded-accounts)) and loads ~30 DEFRA/DESNZ 2025 emission factors.

## Environment variables

### `backend/.env`

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | no | `development` | Set to `production` to enable fail-fast on missing `JWT_SECRET` |
| `PORT` | no | `8001` | HTTP port |
| `JWT_SECRET` | **yes in production** | dev-only fallback | Use `openssl rand -hex 32` to generate |
| `JWT_EXPIRES_IN` | no | `24h` | Any ms/jwt-compatible duration |
| `DB_HOST` / `DB_PORT` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` | yes | `localhost` / `5432` / `ecotrip` / `postgres` / (empty) | |
| `GEMINI_API_KEY` | yes | — | Without this, the app serves a static demo itinerary |
| `GEMINI_MODEL` | no | (auto-ladder) | Force a specific model, e.g. `gemini-2.5-flash` |
| `GOOGLE_PLACES_API_KEY` | yes | — | Enable Places API + Geocoding API + Place Photos in Google Cloud |
| `CORS_ORIGIN` | no | `http://localhost:5174` | Single origin; update for deployments |

### `frontend/.env`

| Variable | Required | Default | Notes |
|---|---|---|---|
| `VITE_BACKEND_URL` | no | (empty) | e.g. `http://localhost:8001`; empty makes the frontend call the same origin |

> **Never commit real keys.** The root `.gitignore` excludes every `.env` file; only `.env.example` templates should ever be committed.

## Running the app

In two terminals:

```bash
# Terminal 1
cd ecotrip/backend && npm run dev     # http://localhost:8001
```

```bash
# Terminal 2
cd ecotrip/frontend && npm run dev    # http://localhost:5174
```

Visit <http://localhost:5174>, register an account, and generate your first trip.

## Seeded accounts

The seed script creates two users for convenience. **Change the passwords for any non-local use.**

| Role | Email | Password |
|---|---|---|
| Admin | `admin@ecotrip.com` | `Admin123!` |
| User  | `test@example.com`  | `Test123!` |

## Carbon model

The methodology page (`/methodology`) renders the live factor table and benchmarks. In summary:

```
total_kg  =  main_journey_kg + local_transport_kg + accommodation_kg + activity_kg

main_journey_kg     =  distance(origin, destination) × 2 × factor(mode) × group_size
local_transport_kg  =  Σ leg_distance × factor(leg_mode) × group_size
accommodation_kg    =  nights × rooms × factor(accommodation_type)
activity_kg         =  Σ factor(activity_type) × √(duration_h / 2)
```

- **Distance** uses the Haversine formula between the Google-geocoded origin and destination.
- **Factors** come from DEFRA / DESNZ 2025 conversion factors, loaded from the DB (admin-editable) and falling back to `carbonEngine.DEFAULT_FACTORS`.
- **Green score** is a piecewise-linear transform of per-person-per-day emissions, anchored at the Hot-or-Cool **Paris-aligned tourism budget (6.6 kg/person/day)** (score 100) and the UK tourism-average benchmark (20 kg/person/day → score ~50).
- **User selections** (`selected_transport`, `selected_hotel`) override inferred defaults when committed; the engine documents the resolution order.

## API surface

Concise overview — full JSDoc is in the route files.

```
POST   /api/auth/register             public, rate-limited
POST   /api/auth/login                public, rate-limited
GET    /api/auth/me                   auth
PUT    /api/auth/profile              auth
PUT    /api/auth/password             auth

GET    /api/trips                     auth
POST   /api/trips/generate            auth + trip-gen limiter
GET    /api/trips/:id                 auth
PUT    /api/trips/:id                 auth (Joi tripUpdateSchema)
DELETE /api/trips/:id                 auth
POST   /api/trips/:id/recalculate     auth
PUT    /api/trips/:id/selections      auth
GET    /api/trips/eco-alternatives/lookup  auth

GET    /api/expenses/:tripId          auth
POST   /api/expenses                  auth
DELETE /api/expenses/:id              auth

GET    /api/stats/dashboard           auth
GET    /api/stats/public              public

GET    /api/places/autocomplete       auth
GET    /api/places/details            auth
GET    /api/places/photo              public (token capability + rate limit)

GET    /api/emissions/factors         public

GET    /api/admin/users               admin
PUT    /api/admin/users/:id           admin + audit log
GET    /api/admin/emission-factors    admin
PUT    /api/admin/emission-factors/:id  admin + audit log
GET    /api/admin/audit-log           admin
```

## Architectural decisions

### Shared carbon engine
`backend/src/services/carbonEngine.js` and `frontend/src/lib/carbonEngine.js` are pure-function mirrors. The frontend uses its copy for optimistic live updates while editing; the backend re-runs the same math on save to produce the authoritative totals.

### Backend proxy for Google APIs
Every Google Places call — including photo fetches — is tunnelled through `/api/places/*`. The Google API key never reaches the browser. Photo responses are streamed through the server so even the final image URL carries no credentials.

### In-DB cache
All Gemini and Google Places responses are cached in the `api_cache` table keyed by a deterministic hash (including trip dates, origin/destination, and full prompt inputs). 24-hour TTL for itineraries, 30-day for geocoding, 14-day for place details. Hits skip the external call entirely.

### Model-ladder for Gemini
`geminiService.js` tries `gemini-2.5-flash` → `gemini-flash-latest` → `gemini-2.5-flash-lite` in order, swallowing 404s and JSON-parse errors but not other failures. If all models fail, a deterministic demo itinerary is served so the UI never breaks.

### Decision-support flow
Gemini always returns 3–5 transport options and 4–6 hotels. The user commits one of each via the Travel / Stay tabs, which calls `PUT /api/trips/:id/selections`. The backend re-runs the carbon engine with the committed choices taking precedence over upfront preferences, stores the new totals, and returns the refreshed trip.

## Security notes

- **JWT secret** — the backend refuses to start in production with a missing or default secret.
- **Passwords** — bcrypt with cost factor 12.
- **Rate limits** — separate ceilings for auth (10 / 15 min), trip generation (per-user), and everything else (100 / 15 min).
- **SQL** — every query parameterised; `UPDATE` statements build column lists from whitelists.
- **XSS** — Gemini-provided URLs are passed through `safeUrl()` so `javascript:` / `data:` hrefs are neutralised.
- **CORS** — single configurable origin; tokens travel in `Authorization: Bearer` headers, not cookies.
- **Admin role** — granted only via seed / direct SQL. The public register endpoint ignores any `role` field.

## Troubleshooting

| Problem | Fix |
|---|---|
| `column "currency" of relation "expenses" does not exist` | Run `npm run migrate` in `backend/` |
| Trip generation returns the same itinerary for different dates | Expected pre-v4 cache rows age out via TTL, or truncate `api_cache` |
| "Login failed" in a dev browser tab | Make sure your tab points at `http://localhost:5174` and the backend is on `8001` (check the port in the terminal — Vite auto-increments on conflict) |
| Gemini 404 `model is no longer available` | Set `GEMINI_MODEL=gemini-2.5-flash` in `backend/.env` |
| Images not loading on trip cards | Confirm `GOOGLE_PLACES_API_KEY` is set and the key has Places API + Place Photos enabled |
| `JWT_SECRET must be set` at startup | Set a strong secret in `backend/.env` before running in production |

---

© Abigail Rodrigues — BSc Computer Science final-year project.
