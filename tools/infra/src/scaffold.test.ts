import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';

const root = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

// ─── Acceptance Criteria (Issue #1) ────────────────────────────────
// Given a fresh checkout of the repo
// When developer runs 'make setup'
// Then all Docker dependencies boot and 'turbo dev' starts without errors

describe('pnpm workspace', () => {
  it('declares every application, service and package', () => {
    const workspace = parseYaml(read('pnpm-workspace.yaml')) as { packages: string[] };
    expect(workspace.packages).toEqual(
      expect.arrayContaining(['apps/*', 'services/*', 'packages/*']),
    );
  });

  it('pins a packageManager so turbo can resolve the workspace', () => {
    // Turborepo 2.x hard-fails with "Could not resolve workspace.
    // Missing devEngines.packageManager or legacy packageManager field"
    // when this field is absent, so `make setup` could never boot.
    const pkg = JSON.parse(read('package.json')) as { packageManager?: string };
    expect(pkg.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+/);
  });

  it('marks every workspace member as private', () => {
    const members = [
      'apps/web',
      'apps/api-gateway',
      'services/auth-service',
      'services/user-service',
      'packages/db',
      'packages/types',
      'packages/validators',
      'packages/auth',
      'packages/config',
      'packages/logger',
      'packages/catalog',
      'packages/chat',
      'packages/search',
      'services/listing-service',
      'services/order-service',
      'services/payment-service',
      'services/chat-service',
      'services/dispute-service',
      'services/image-service',
    ];
    for (const member of members) {
      const pkg = JSON.parse(read(`${member}/package.json`)) as {
        private?: boolean;
        name?: string;
      };
      expect(pkg.name, `${member} needs a scoped name`).toMatch(/^@partspeddle\//);
      expect(pkg.private, `${member} must be private`).toBe(true);
    }
  });
});

describe('turbo pipeline', () => {
  const turbo = JSON.parse(read('turbo.json')) as {
    tasks: Record<string, { dependsOn?: string[]; persistent?: boolean; cache?: boolean }>;
  };

  it('defines the task graph used by make dev / make test', () => {
    for (const task of ['build', 'dev', 'lint', 'test', 'typecheck']) {
      expect(turbo.tasks[task], `turbo task "${task}" missing`).toBeDefined();
    }
  });

  it('marks dev as persistent and uncached', () => {
    expect(turbo.tasks.dev.persistent).toBe(true);
    expect(turbo.tasks.dev.cache).toBe(false);
  });
});

describe('docker compose dependencies', () => {
  const compose = parseYaml(read('docker-compose.yml')) as {
    services: Record<string, Record<string, unknown>>;
    volumes: Record<string, unknown>;
  };

  // `make setup` only needs the backing services; the node/rust processes
  // run natively via turbo/cargo in `make dev`.
  it.each([
    ['postgres', 5432],
    ['redis', 6379],
    ['typesense', 8108],
  ])('boots %s on port %i', (service, port) => {
    const svc = compose.services[service];
    expect(svc, `${service} service missing`).toBeDefined();
    expect(svc.ports as string[]).toContain(`${port}:${port}`);
    expect(svc.healthcheck, `${service} needs a healthcheck`).toBeDefined();
  });

  it('uses PostgreSQL 16, Redis 7 and Typesense 26 images', () => {
    expect(compose.services.postgres.image).toBe('postgres:16-alpine');
    expect(compose.services.redis.image).toBe('redis:7-alpine');
    expect(compose.services.typesense.image).toBe('typesense/typesense:26.0');
  });

  it('keeps `volumes` free of stray service definitions', () => {
    // Regression: payment-service: was nested under volumes:, which made
    // `docker compose up` reject the whole file.
    for (const [name, value] of Object.entries(compose.volumes)) {
      expect(value, `volume "${name}" must be a bare volume`).toBeNull();
    }
  });

  it('defines every application service on its documented port', () => {
    const expected: Array<[string, number]> = [
      ['auth-service', 4001],
      ['user-service', 4002],
      ['listing-service', 4003],
      ['order-service', 4004],
      ['payment-service', 4005],
      ['chat-service', 4006],
      ['dispute-service', 4007],
    ];
    for (const [service, port] of expected) {
      const svc = compose.services[service];
      expect(svc, `${service} missing from compose`).toBeDefined();
      expect(svc.ports as string[], `${service} port`).toContain(`${port}:${port}`);
    }
  });

  it('gates app services behind an opt-in profile', () => {
    const appServices = Object.entries(compose.services).filter(([name]) =>
      name.endsWith('-service'),
    );
    for (const [name, svc] of appServices) {
      expect(svc.profiles, `${name} should be opt-in`).toEqual(['services']);
    }
  });
});

describe('cargo workspace', () => {
  const cargo = read('Cargo.toml');

  it('pins the Rust 1.99.1 toolchain across local, workspace and Docker builds', () => {
    expect(read('rust-toolchain.toml')).toContain('channel = "1.99.1"');
    expect(cargo).toContain('rust-version = "1.99"');
    expect(read('infrastructure/docker/engines/Dockerfile.rust')).toContain(
      'FROM rust:1.99.1-slim-bookworm AS planner',
    );
  });

  it('registers every engine crate as a workspace member', () => {
    const members = [
      'fitment-engine',
      'vin-engine',
      'censor-engine',
      'shipping-engine',
      'pricing-engine',
      'image-pipeline',
      'search-indexer',
      'trust-engine',
    ];
    for (const engine of members) {
      const path = `engines/${engine}`;
      const listed = cargo.includes(`"${path}"`);
      // trust-engine has no Cargo.toml yet; it becomes a member when built.
      const hasManifest = (() => {
        try {
          read(`${path}/Cargo.toml`);
          return true;
        } catch {
          return false;
        }
      })();
      expect(listed, `${path} must be a workspace member`).toBe(hasManifest);
      expect(hasManifest, `${path}/Cargo.toml must exist`).toBe(true);
    }
  });

  it('shares telemetry/errors/db/http crates', () => {
    for (const crate of ['pp-telemetry', 'pp-errors', 'pp-db', 'pp-http']) {
      expect(cargo).toContain(`engines/shared/${crate}`);
    }
  });

  it('gives every workspace member a manifest that compiles in-tree', () => {
    const members = cargo
      .split('members = [')[1]
      .split(']')[0]
      .match(/"([^"]+)"/g)!
      .map((m) => m.replace(/"/g, ''));
    for (const member of members) {
      expect(() => read(`${member}/Cargo.toml`), `${member} manifest`).not.toThrow();
    }
  });
});

describe('environment contract', () => {
  it('documents every port the local stack binds', () => {
    const env = read('.env.example');
    for (const key of [
      'AUTH_SERVICE_PORT',
      'USER_SERVICE_PORT',
      'FITMENT_ENGINE_URL',
      'VIN_ENGINE_URL',
      'CENSOR_ENGINE_URL',
      'SHIPPING_ENGINE_URL',
      'PRICING_ENGINE_URL',
      'IMAGE_PIPELINE_URL',
      'API_GATEWAY_URL',
    ]) {
      expect(env, `.env.example missing ${key}`).toContain(key);
    }
  });

  it('exposes a search-indexer port for the typesense engine', () => {
    // The gateway proxies /api/v1/search to :5007, so the URL must be declared.
    expect(read('.env.example')).toContain('SEARCH_INDEXER_URL');
  });
});

describe('make targets', () => {
  const makefile = read('Makefile');

  it('provides the documented workflow targets', () => {
    for (const target of ['setup', 'dev', 'test']) {
      expect(makefile, `missing ${target}:`).toMatch(new RegExp(`^${target}:`, 'm'));
    }
  });

  it('does not fail on a missing .env during setup', () => {
    // `include .env` aborts make with "No such file or directory" on a fresh
    // checkout — exactly the state the acceptance criteria start from.
    expect(makefile).toMatch(/^-?include \.env$/m);
  });

  it('waits for docker health before declaring setup done', () => {
    expect(makefile).toMatch(/docker compose .*up -d.*--wait/);
  });
});

describe('ci pipeline', () => {
  const ci = parseYaml(read('.github/workflows/ci.yml')) as {
    jobs: Record<string, unknown>;
  };

  it('runs TypeScript and Rust gates', () => {
    expect(ci.jobs['ts-lint-test']).toBeDefined();
    expect(ci.jobs['rust-lint-test']).toBeDefined();
  });
});

describe('prisma datasource', () => {
  const schema = read('packages/db/prisma/schema.prisma');

  it('declares a generator and a PostgreSQL datasource', () => {
    // `make setup` runs `prisma generate` + `prisma migrate dev`; both fail
    // immediately when either block is missing.
    expect(schema).toMatch(/generator client \{/);
    expect(schema).toMatch(/provider\s*=\s*"prisma-client-js"/);
    expect(schema).toMatch(/datasource db \{/);
    expect(schema).toMatch(/provider\s*=\s*"postgresql"/);
    expect(schema).toMatch(/url\s*=\s*env\("DATABASE_URL"\)/);
  });
});
