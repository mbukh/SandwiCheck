import { stat } from 'node:fs/promises';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { etag, RETAINED_304_HEADERS } from 'hono/etag';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import createHttpError from 'http-errors';
import mongoose from 'mongoose';
import connectDB from './config/db.ts';
import { UPLOADS_DIR } from './config/dir.ts';
import errorHandler from './middleware/errorHandler.ts';
import { isAllowedOrigin, originCheck } from './middleware/originCheckMiddleware.ts';
import { createRateLimit } from './middleware/rateLimit.ts';
import { requestLog } from './middleware/requestLog.ts';
import authRoutes from './routes/authRoutes.ts';
import ingredientsRoutes from './routes/ingredientsRoutes.ts';
import sandwichesRoutes from './routes/sandwichesRoutes.ts';
import usersRoutes from './routes/usersRoutes.ts';
import { handleTrpc } from './trpc/init.ts';
import { appRouter } from './trpc/router.ts';
import type { AppEnv } from './types/app.ts';
import logger, { generateRequestId, getLoggerLevel } from './utils/logger.ts';
import { limitRequestBody } from './utils/requestInput.ts';
import { ensureWebpCopy } from './utils/webpCopies.ts';

// Not strict: the client also calls list addresses with a slash at the end.
const app = new Hono<AppEnv>({ strict: false });

// ==== For every request, in this order: also a refused request gets an id and the security headers ==== //

// Keeps a sensible id sent by a proxy, so requests can be traced across servers.
app.use(requestId({ limitLength: 64, generator: generateRequestId }));

// This server only answers with JSON and pictures, so a browser never needs to run or frame anything from it.
app.use(
  secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    xFrameOptions: 'DENY',
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    // The client shows our pictures from another domain.
    crossOriginResourcePolicy: false,
  }),
);

// HTTP request logging (debug level only)
if (getLoggerLevel() === 'debug') {
  app.use(requestLog);
}

/*
 * CORS cross-domain access. Enforce the CLIENT_URL allowlist; in local dev, additionally allow any
 * localhost origin — but never reflect an arbitrary origin back with credentials. The allowlist lives
 * in originCheckMiddleware so CORS and the CSRF origin check can never drift apart.
 * Before the rate limit, so our site can read its "too many requests" reply.
 */
app.use(cors({ origin: (origin) => (isAllowedOrigin(origin) ? origin : null), credentials: true }));

app.use(
  '/api/*',
  createRateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 500, // limit each IP to 500 requests per windowMs
    message: 'Too many requests, please try again later',
  }),
);

/*
 * CSRF origin check: CORS only stops cross-site pages from READING responses —
 * no-preflight requests (HTML form posts, multipart uploads) still EXECUTE.
 * Block state-changing requests from foreign web origins outright.
 */
app.use(originCheck);

app.use(limitRequestBody);

// === Main routes === //
app.route('/api/v1/ingredients', ingredientsRoutes);
app.route('/api/v1/sandwiches', sandwichesRoutes);
app.route('/api/v1/auth', authRoutes);
app.route('/api/v1/users', usersRoutes);

app.all('/api/trpc/*', handleTrpc('/api/trpc', appRouter));

app.all('/api/*', () => {
  throw createHttpError.NotFound('Route not found');
});

/*
 * === Uploaded pictures === //
 * Only pictures the app itself saves: no hidden files, no other types, no nested folders.
 */
const PICTURE_PATH = /^\/uploads\/(ingredients|sandwiches|profile-pictures)\/[\w-]+\.(png|jpe?g)$/;
const WEBP_PATH = /^\/uploads\/webp\/([1-9]\d{2,3})\/([a-z-]+)\/([\w-]{1,250})\.webp$/;

/*
 * Browsers show their WebP copy for a week without asking, then still show it while they check for a new one: an
 * ingredient keeps the name of its picture when the picture is replaced.
 */
const WEBP_CACHE = 'public, max-age=604800, stale-while-revalidate=31536000';

app.get(
  '/uploads/*',
  async (c, next) => {
    const [, width, folder, name] = WEBP_PATH.exec(c.req.path) ?? [];
    const isServed = name ? await ensureWebpCopy(Number(width), String(folder), name) : PICTURE_PATH.test(c.req.path);
    return isServed ? next() : c.notFound();
  },
  // Answers "not changed" when the browser already has the picture. CORS headers must survive that.
  etag({
    retainedHeaders: [...RETAINED_304_HEADERS, 'access-control-allow-origin', 'access-control-allow-credentials'],
  }),
  serveStatic({
    root: UPLOADS_DIR,
    rewriteRequestPath: (path) => path.replace('/uploads', ''),
    onFound: async (path, c) => {
      const { size, mtimeMs } = await stat(path);
      c.header('ETag', `W/"${size.toString(16)}-${Math.trunc(mtimeMs).toString(16)}"`);
      c.header('Cache-Control', WEBP_PATH.test(c.req.path) ? WEBP_CACHE : 'public, max-age=0');
    },
  }),
);

app.notFound((c) => c.json({ success: false, error: { status: 404, message: 'Route not found' } }, 404));
app.onError(errorHandler);

// Start server
const PORT = Number(process.env.PORT || 5001);

// Initialize database connection before starting server
let server: ReturnType<typeof serve> | undefined;
try {
  await connectDB();
  server = serve({ fetch: app.fetch, port: PORT }, () => {
    const nodeEnvironment = process.env.NODE_ENV || 'local';
    logger.info('Server started', {
      environment: nodeEnvironment,
      port: PORT,
    });
  });
} catch (error) {
  const err = error as Error;
  logger.error('Failed to start server - MongoDB connection required', {
    error: {
      name: err.name,
      message: err.message,
    },
  });
  throw error;
}

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception - shutting down:', {
    message: error.message,
    stack: error.stack,
    name: error.name,
  });
  // Give logger time to flush before exiting
  setTimeout(() => {
    if (server) {
      server.close(() => process.exit(1));
    } else {
      process.exit(1);
    }
  }, 1000);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (error, _promise) => {
  const err = error as Error | undefined;
  logger.error('Unhandled Rejection - shutting down:', {
    message: err?.message || String(error),
    stack: err?.stack,
    name: err?.name,
  });
  // Give logger time to flush before exiting
  setTimeout(() => {
    if (server) {
      server.close(() => process.exit(1));
    } else {
      process.exit(1);
    }
  }, 1000);
});

// Close the HTTP server (stop accepting connections, drain in-flight) then Mongo.
const closeForShutdown = async (): Promise<void> => {
  const httpServer = server;
  if (httpServer) {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()));
    });
  }
  await mongoose.connection.close();
};

/*
 * Graceful shutdown. As PID 1 in a container, Node ignores SIGTERM/SIGINT unless we
 * handle them explicitly — otherwise `docker stop` waits the full 10s grace period
 * and then SIGKILLs. Exit 0 once the server and DB connection have closed.
 */
let shuttingDown = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    /*
     * Ignore repeated signals (a second Ctrl-C, an orchestrator retry, SIGINT-then-SIGTERM).
     * Re-entering closeForShutdown would call httpServer.close() on an already-closing server,
     * which rejects with ERR_SERVER_NOT_RUNNING and turns a clean exit into exit(1).
     */
    if (shuttingDown) {
      logger.info('Shutdown already in progress, ignoring repeated signal', { signal });
      return;
    }
    shuttingDown = true;

    logger.info('Received shutdown signal, closing server', { signal });

    // Backstop: if a stuck keep-alive connection prevents a clean close, force-exit.
    const forceExit = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, 10_000);
    forceExit.unref();

    void (async () => {
      try {
        await closeForShutdown();
        clearTimeout(forceExit);
        logger.info('Shutdown complete');
        process.exit(0);
      } catch (error) {
        const err = error as Error;
        logger.error('Error during graceful shutdown', { message: err.message, name: err.name });
        process.exit(1);
      }
    })();
  });
}
