import Fastify, {
  type FastifyInstance,
  type FastifyPluginAsync,
  type FastifyReply,
  type FastifyRequest,
  type HookHandlerDoneFunction,
} from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';

/**
 * Shared HTTP bootstrap for the TypeScript services.
 *
 * Five services had routes and a `dev` script pointing at `src/index.ts` that
 * did not exist — `pnpm dev` died immediately with MODULE_NOT_FOUND. Rather
 * than paste the same 40 lines into each one, they all call this.
 *
 * `logger: false` matches the rest of the repo: services log through
 * `@partspeddle/logger` so the output shape stays consistent, instead of
 * Fastify's own pino instance.
 */

export interface ServiceOptions {
  /** Service name, used for `/health` and log lines. */
  name: string;
  /** Env var holding the port (e.g. `PAYMENT_SERVICE_PORT`). */
  portVar: string;
  defaultPort: number;
  /** Route plugins to mount under `prefix`, behind `preHandler` if given. */
  routes: FastifyPluginAsync;
  /**
   * Route plugins mounted under `prefix` *without* `preHandler`.
   *
   * Needed when one prefix mixes credential types: the payment service takes a
   * user JWT for checkout but a shared `x-scanner-secret` for the border
   * scanner, which has no token to present.
   */
  publicRoutes?: FastifyPluginAsync;
  prefix?: string;
  /**
   * Mounted as a `preHandler` hook on the route scope only, so `/health` stays
   * open for container probes.
   */
  preHandler?: (
    request: FastifyRequest,
    reply: FastifyReply,
    done: HookHandlerDoneFunction,
  ) => Promise<unknown> | unknown;
}

export function buildServiceApp(options: ServiceOptions): FastifyInstance {
  const app = Fastify({ logger: false });

  app.register(helmet);
  app.register(cors, { origin: true, credentials: true });

  app.get('/health', async () => ({ status: 'ok', service: options.name }));

  const prefix = options.prefix ?? '/api/v1';

  app.register(
    async (scope) => {
      if (options.preHandler) scope.addHook('preHandler', options.preHandler);
      await scope.register(options.routes);
    },
    { prefix },
  );

  if (options.publicRoutes) {
    app.register(
      async (scope) => {
        await scope.register(options.publicRoutes!);
      },
      { prefix },
    );
  }

  return app;
}

/** Reads the port from `portVar`, falling back to `defaultPort`. */
export function resolvePort(portVar: string, defaultPort: number): number {
  const raw = process.env[portVar];
  if (raw === undefined || raw === '') return defaultPort;

  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`${portVar} must be a valid TCP port, got ${JSON.stringify(raw)}`);
  }
  return port;
}
