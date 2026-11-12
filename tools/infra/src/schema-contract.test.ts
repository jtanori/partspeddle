import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The service routes assume things about `schema.prisma` that TypeScript cannot
 * check here: `prisma generate` needs to download an engine, which fails on an
 * offline machine, so `PrismaClient` degrades to an untyped surface and every
 * `include:` / `data:` object passes. Five real breakages hid behind that:
 *
 *   - `Order` had no `seller` / `listing` relation, but payouts and order
 *     history `include` them
 *   - `SellerProfile` had no `platformFeePercent`, but checkout reads it
 *   - `UpdateBuyerProfileSchema` carries `preferredLang`, which is a `User`
 *     column, and the route passed the whole body to `buyerProfile.update`
 *   - `Address.userId` and `SavedVehicle.userId` are required, and the create
 *     routes never supplied them
 *
 * These assertions pin the schema half of each contract so a schema edit that
 * breaks a route fails here instead of on the next request.
 */

const repoRoot = resolve(__dirname, '../../..');
const schema = readFileSync(resolve(repoRoot, 'packages/db/prisma/schema.prisma'), 'utf8');

/** field name -> declared type, for one model block. */
function fieldsOf(model: string): Map<string, string> {
  const block = schema.match(new RegExp(`\\nmodel ${model} \\{\\n([\\s\\S]*?)\\n\\}`));
  if (!block) throw new Error(`model ${model} not found in schema.prisma`);

  const fields = new Map<string, string>();
  for (const rawLine of block[1].split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('@@') || line.startsWith('@')) continue;

    const [name, type] = line.split(/\s+/);
    if (name && type) fields.set(name, type);
  }
  return fields;
}

describe('schema contract for the service routes', () => {
  it('Order exposes the relations the payout and history routes include', () => {
    const order = fieldsOf('Order');

    // payouts.ts / checkout.ts: include: { seller: { include: { sellerProfile: true } } }
    expect(order.get('seller')).toBe('User');
    // order history is scoped by buyer
    expect(order.get('buyer')).toBe('User');
    // history.ts: include: { listing: true }
    expect(order.get('listing')).toBe('Listing');

    // …and the scalar keys the relations are built on.
    for (const key of ['buyerId', 'sellerId', 'listingId']) {
      expect(order.has(key)).toBe(true);
    }
  });

  it('SellerProfile carries the per-seller fee checkout reads', () => {
    const sellerProfile = fieldsOf('SellerProfile');
    expect(sellerProfile.has('platformFeePercent')).toBe(true);
    // Checkout falls back to a default when it is null, so it must be nullable.
    expect(sellerProfile.get('platformFeePercent')).toContain('?');
  });

  it('keeps preferredLang on User, not BuyerProfile', () => {
    // profile.ts splits the validated body: preferredLang -> user.update,
    // everything else -> buyerProfile.update. If it ever moves, that split
    // starts dropping a field.
    expect(fieldsOf('User').has('preferredLang')).toBe(true);
    expect(fieldsOf('BuyerProfile').has('preferredLang')).toBe(false);
  });

  it('keeps userId required on Address and SavedVehicle', () => {
    // The create routes must supply it; a NOT NULL column with no default
    // fails at runtime with "Argument userId is missing".
    for (const model of ['Address', 'SavedVehicle']) {
      const fields = fieldsOf(model);
      expect(fields.get('userId')).toBe('String');
      expect(fields.get('userId')).not.toContain('?');
    }
  });

  it('gives every OrderStatus a value the dispute flow expects', () => {
    const block = schema.match(/\nenum OrderStatus \{\n([\s\S]*?)\n\}/);
    expect(block).not.toBeNull();
    const values = block![1]
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('//'))
      .map((l) => l.split(/\s+/)[0]);

    // Issue #11 freezes escrow by moving the order to DISPUTED rather than
    // CANCELLED; the payout path keys off it.
    expect(values).toContain('DISPUTED');
    expect(values).toContain('PENDING_PAYMENT');
  });
});

describe('issue #1 — core vehicle & part taxonomy', () => {
  it('models an explicitly bilingual category label', () => {
    const category = fieldsOf('PartCategory');

    // Issue #1 replaces the single `name` with explicit EN/ES columns so a
    // category can never be seeded half-translated.
    expect(category.has('nameEn')).toBe(true);
    expect(category.has('nameEs')).toBe(true);
    expect(category.has('name')).toBe(false);
  });

  it('stores the vPIC submodel on vehicles', () => {
    expect(fieldsOf('Vehicle').has('submodel')).toBe(true);
  });

  it('lets the database generate fitment UUIDs', () => {
    // `@default(uuid())` is client-side only: a table created from it has no DB
    // default, so the Rust seeders' INSERTs (which omit `id`) fail with a NOT
    // NULL violation. These tables must use a dbgenerated default.
    for (const model of ['Vehicle', 'PartCategory', 'OemPart', 'Fitment']) {
      const id = fieldsOf(model).get('id') ?? '';
      expect(id, `${model}.id`).toBe('String');
      const block = schema.match(new RegExp(`\\nmodel ${model} \\{\\n([\\s\\S]*?)\\n\\}`))![1];
      const idLine = block.split('\n').find((l) => l.trim().startsWith('id '))!;
      expect(idLine, `${model}.id default`).toContain('dbgenerated');
    }
  });
});

describe('issue #1 — migration is safe on a Prisma-created database', () => {
  const sql = readFileSync(
    resolve(repoRoot, 'engines/fitment-engine/migrations/20250101000001_initial_schema.sql'),
    'utf8',
  );

  it('never creates a table without IF NOT EXISTS', () => {
    // `make setup` runs `prisma migrate dev` first, which already creates all
    // six tables. SQLx then runs this migration on boot; an unguarded
    // CREATE TABLE aborted startup with 'relation "vehicles" already exists'.
    const unguarded = sql
      .split('\n')
      .filter((line) => /^CREATE TABLE (?!IF NOT EXISTS)/.test(line));
    expect(unguarded).toEqual([]);
  });

  it('never creates an index without IF NOT EXISTS', () => {
    const unguarded = sql
      .split('\n')
      .filter((line) => /^CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/.test(line));
    expect(unguarded).toEqual([]);
  });

  it('drops each trigger before recreating it', () => {
    const triggers = sql.match(/^CREATE TRIGGER (\w+)/gm) ?? [];
    expect(triggers.length).toBeGreaterThan(0);
    for (const line of triggers) {
      const name = line.replace('CREATE TRIGGER ', '');
      expect(sql).toContain(`DROP TRIGGER IF EXISTS ${name}`);
    }
  });

  it('declares the partial unique index the NHTSA upsert depends on', () => {
    // Prisma cannot express a partial index, so the ON CONFLICT clause in
    // nhtsa.rs fails without this.
    expect(sql).toContain('uq_vehicles_ymm_no_variant');
    expect(sql).toMatch(/WHERE trim IS NULL AND engine_code IS NULL/);
  });
});
