import { app } from './app.js';
import { userService } from './container/user.js';
import { prisma } from './db/prisma.js';

const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

const level = process.env.LOG_LEVEL;
const fastify = app({ logger: level ? { level } : false });

const cleanup = setInterval(() => {
  userService
    .cleanupSessions()
    .catch((err) => console.error('Session cleanup failed:', err));
}, CLEANUP_INTERVAL_MS);
cleanup.unref();

async function shutdown(signal) {
  clearInterval(cleanup);
  try {
    await fastify.close();
    await prisma.$disconnect();
    process.exit(0);
  } catch (err) {
    console.error(`Shutdown after ${signal} failed:`, err);
    process.exit(1);
  }
}
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

try {
  const address = await fastify.listen({
    port: Number(process.env.PORT) || 3000,
    host: process.env.HOST || '127.0.0.1',
  });
  fastify.log.info(`Server listening at ${address}`);
} catch (err) {
  console.error('Server failed to start:', err);
  process.exit(1);
}
