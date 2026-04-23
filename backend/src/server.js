// Bootstraps the Express app: checks DB connectivity, then listens on env.port.
import app from './app.js';
import env from './config/env.js';
import logger from './utils/logger.js';
import pool from './config/database.js';

const startServer = async () => {
  try {
    // Fail fast if Postgres is unreachable (migrations not run, wrong host, etc.).
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    logger.info('Database connected successfully');

    app.listen(env.port, () => {
      logger.info(`EcoTrip API server running on port ${env.port} in ${env.nodeEnv} mode`);
    });
  } catch (err) {
    logger.error('Failed to start server', { error: err.message });
    process.exit(1);
  }
};

process.on('unhandledRejection', (err) => {
  logger.error('Unhandled rejection', { error: err.message, stack: err.stack });
  process.exit(1);
});

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  await pool.end();
  process.exit(0);
});

startServer();
