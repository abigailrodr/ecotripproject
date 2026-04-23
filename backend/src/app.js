// Express application factory: middleware stack + /api/* routers + 404 + global error handler.
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import env from './config/env.js';
import logger from './utils/logger.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import { globalErrorHandler } from './middleware/errorHandler.js';

import authRoutes from './routes/auth.js';
import tripRoutes from './routes/trips.js';
import expenseRoutes from './routes/expenses.js';
import statsRoutes from './routes/stats.js';
import adminRoutes from './routes/admin.js';
import emissionsRoutes from './routes/emissions.js';
import placesRoutes from './routes/places.js';

const app = express();

// Security headers, CORS, JSON body (10mb cap for large itinerary payloads).
app.use(helmet());
app.use(cors({ origin: env.corsOrigin, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

const morganStream = { write: (message) => logger.info(message.trim()) };
app.use(morgan('combined', { stream: morganStream }));

// All /api routes share one rate limiter (see middleware/rateLimiter.js).
app.use('/api', apiLimiter);

app.use('/api/auth', authRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/emissions', emissionsRoutes);
app.use('/api/places', placesRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.use(globalErrorHandler);

export default app;
