import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { xss } from 'express-xss-sanitizer';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import hpp from 'hpp';
import createHttpError from 'http-errors';
import mongoose from 'mongoose';
import morgan from 'morgan';
import connectDB from './config/db.ts';
import { CLIENT_DIR, UPLOADS_DIR } from './config/dir.ts';
import errorHandler from './middleware/errorHandler.ts';
import { isAllowedOrigin, originCheck } from './middleware/originCheckMiddleware.ts';
import requestIdMiddleware from './middleware/requestIdMiddleware.ts';
import authRoutes from './routes/authRoutes.ts';
import ingredientsRoutes from './routes/ingredientsRoutes.ts';
import sandwichesRoutes from './routes/sandwichesRoutes.ts';
import usersRoutes from './routes/usersRoutes.ts';
import logger, { getLoggerLevel, morganStream } from './utils/logger.ts';
import { PASSWORD_FIELDS } from './utils/passwords.ts';

const app = express();

/*
 * ==== Trust proxy ==== //
 * The app runs behind a single nginx reverse proxy (container bound to 127.0.0.1).
 * Trust exactly one hop so `req.ip` and express-rate-limit keys resolve to the real
 * client IP from `X-Forwarded-For` instead of the upstream/gateway address.
 * NOTE: do NOT use `true` here — it would let clients spoof X-Forwarded-For and
 * bypass IP-based rate limiting. Increase the number if more proxies are added.
 */
app.set('trust proxy', 1);

// Rate limiter
app.use(
  '/api/',
  rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 500, // limit each IP to 500 requests per windowMs
    message: 'Too many requests, please try again later',
  }),
);
/*
 * CORS cross-domain access. Enforce the CLIENT_URL allowlist (and same-origin /
 * no-origin requests); in local dev, additionally allow any localhost origin — but
 * never reflect an arbitrary origin back with credentials, which the previous
 * `NODE_ENV === 'local' || ...` did. The allowlist lives in originCheckMiddleware
 * so CORS and the CSRF origin check can never drift apart.
 */
app.use(
  cors({
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    credentials: true,
  }),
);
/*
 * CSRF origin check: CORS only stops cross-site pages from READING responses —
 * no-preflight requests (HTML form posts, multipart uploads) still EXECUTE.
 * Block state-changing API requests from foreign web origins outright.
 */
app.use('/api/', originCheck);

// Body parser middleware
app.use(express.json({ limit: '5kb' }));
// Cookies parser
app.use(cookieParser());

// ==== Request ID Middleware (for request tracing) ==== //
app.use(requestIdMiddleware);

/*
 * ==== HTTP Request Logging (debug level only) ==== //
 * Only log HTTP requests when LOG_LEVEL is 'debug'
 * SECURITY: Custom format to sanitize sensitive headers and URLs
 */
if (getLoggerLevel() === 'debug') {
  const nodeEnvironment = process.env.NODE_ENV || 'local';

  // Custom morgan format that sanitizes sensitive data
  const sanitizedFormat: morgan.FormatFn = (tokens, request, res) => {
    const method = tokens.method?.(request, res) ?? '';
    const url = tokens.url?.(request, res) ?? '';
    const status = tokens.status?.(request, res) ?? '';
    const responseTime = tokens['response-time']?.(request, res) ?? '';
    const remoteAddr = tokens['remote-addr']?.(request, res) ?? '';
    // const userAgent = tokens['user-agent'](request, res);

    // Sanitize URL - remove tokens from query params and paths
    let sanitizedUrl = url;
    // Remove tokens from URL path (e.g., /confirm-email/TOKEN)
    sanitizedUrl = sanitizedUrl.replaceAll(
      /\/(confirm-email|reset-password|reset-password\/)[^/\s]+/gi,
      (match: string) => {
        const parts = match.split('/');
        if (parts.length > 0) {
          const lastPart = parts.at(-1);
          // If it looks like a token (long alphanumeric), mask it
          if (lastPart && lastPart.length > 20 && /^[a-zA-Z0-9_-]+$/.test(lastPart)) {
            return `${parts.slice(0, -1).join('/')}/${lastPart.slice(0, 4)}***${lastPart.slice(Math.max(0, lastPart.length - 4))}`;
          }
        }
        return match;
      },
    );
    // Remove tokens from query params
    sanitizedUrl = sanitizedUrl.replaceAll(/([?&])(token|resetToken|confirmationToken)=[^&\s]+/gi, '$1$2=***');

    const logMessage = `${sanitizedUrl} ${status} ${responseTime}ms`;
    if (nodeEnvironment === 'production') {
      return logMessage;
    }
    // Development: more details but still sanitized
    return `${method} ${logMessage} - ${remoteAddr}`;
  };

  app.use(morgan(sanitizedFormat, { stream: morganStream }));
}

/*
 * ==== Security ==== //
 * parse URL-encoded data received from the client
 */
app.use(express.urlencoded({ extended: true }));
// helmet: A middleware for securing Express apps by setting various HTTP headers
app.use(helmet({ crossOriginResourcePolicy: false }));
/*
 * xss-clean: A middleware for sanitizing user input (req.body, req.query, and req.params) to prevent XSS attacks.
 * Passwords are only ever hashed, and changing them would weaken them.
 */
app.use(xss({ allowedKeys: PASSWORD_FIELDS }));
// hpp: A middleware for preventing HTTP Parameter Pollution attacks.
app.use(hpp());

// === Main routes === //
app.use('/api/v1/ingredients', ingredientsRoutes);
app.use('/api/v1/sandwiches', sandwichesRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', usersRoutes);

// Unknown API routes return a JSON 404 instead of falling through to the SPA static handler
app.use('/api', (req, res, next) => next(createHttpError.NotFound('Route not found')));

/*
 * === Forward static content === //
 * Front-End
 */
app.use('/', express.static(CLIENT_DIR));
// Uploads folder
app.use('/uploads', express.static(UPLOADS_DIR));

// === Error handler (must be registered last so it catches errors from all routes) === //
app.use(errorHandler);

// Start server
const PORT = process.env.PORT || 5001;

// Initialize database connection before starting server
let server: ReturnType<typeof app.listen> | undefined;
try {
  await connectDB();
  server = app.listen(PORT, () => {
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
