import app from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { closeQueue, initQueue } from './modules/processing/queue.service.js';

async function start(): Promise<void> {
  await connectDB();
  await initQueue();

  const server = app.listen(env.PORT, () => {
    console.log(`Server is running on http://localhost:${env.PORT}`);
  });

  const shutdown = async () => {
    console.log('Shutting down server...');
    await closeQueue();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
