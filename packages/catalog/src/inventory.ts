/**
 * Bulk yard-inventory CSV ingestion (Issue #6).
 *
 * Pure parsing/normalisation/validation shared by the Rust importer and the
 * listing service. Handles the real-world mess of yard exports: BOMs, CRLF,
 * quoted fields containing commas, `$`/thousand separators, Spanish headers,
 * `Used`/`usado`/`A`/`B`/`C` condition vocabularies and Excel-mangled VINs.
 */

import { normalizeMake, normalizeModel, dedupeKey } from './nhtsa';
import { isProhibited, normalizeHtsCode } from './hts';

export const CONDITION_VALUES = [
  'NEW_OEM',
  'USED_OEM_A',
  'USED_OEM_B',
  'USED_OEM_C',
  'FOR_PARTS_ONLY',
] as const;

export type Condition = (typeof CONDITION_VALUES)[number];

/** Canonical column names. */
export type CanonicalColumn =
  | 'oemPartNumber'
  | 'partName'
  | 'make'
  | 'model'
  | 'year'
  | 'condition'
  | 'price'
  | 'binLocation'
  | 'htsCode'
  | 'quantity';

/** Header aliases seen across yard exports (EN + ES). */
const HEADER_ALIASES: Record<string, CanonicalColumn> = {
  oem_part_number: 'oemPartNumber',
  oem_part_no: 'oemPartNumber',
  oem_partnumber: 'oemPartNumber',
  part_number: 'oemPartNumber',
  partnumber: 'oemPartNumber',
  numero_de_parte: 'oemPartNumber',
  numero_parte: 'oemPartNumber',
  part_name: 'partName',
  name: 'partName',
  descripcion: 'partName',
  description: 'partName',
  pieza: 'partName',
  make: 'make',
  marca: 'make',
  model: 'model',
  modelo: 'model',
  year: 'year',
  anio: 'year',
  ano: 'year',
  condition: 'condition',
  condicion: 'condition',
  cond: 'condition',
  price: 'price',
  precio: 'price',
  bin_location: 'binLocation',
  bin: 'binLocation',
  ubicacion: 'binLocation',
  location: 'binLocation',
  hts_code: 'htsCode',
  hts: 'htsCode',
  quantity: 'quantity',
  cantidad: 'quantity',
  qty: 'quantity',
};

const REQUIRED: CanonicalColumn[] = ['oemPartNumber', 'partName', 'make', 'model', 'year', 'price'];

export interface RawRow {
  [key: string]: string | undefined;
}

export interface NormalizedRow {
  oemPartNumber: string;
  /** Digits/letters only, upper-case — the `oem_parts.normalized_number` key. */
  normalizedPartNumber: string;
  partName: string;
  make: string;
  model: string;
  year: number;
  condition: Condition;
  price: number;
  binLocation: string | null;
  htsCode: string | null;
  quantity: number;
  /** True when the HTS code is banned from cross-border sale. */
  isProhibited: boolean;
  /** Stable identity for re-import dedupe. */
  rowKey: string;
}

export interface RowError {
  row: number;
  field: string;
  message: string;
  raw: RawRow;
}

export interface ParseResult {
  rows: NormalizedRow[];
  errors: RowError[];
  warnings: Array<{ row: number; message: string }>;
}

/**
 * Splits CSV text into rows, honouring quoted fields (which may contain
 * commas, newlines and escaped `""` quotes) and stripping a UTF-8 BOM.
 */
export function parseCsv(text: string): string[][] {
  const clean = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];

    if (inQuotes) {
      if (char === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  // Flush the trailing field/row unless the file ended on a newline.
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

function canonicalizeHeader(header: string): CanonicalColumn | null {
  const key = header
    .trim()
    .toLowerCase()
    .replace(/^\uFEFF/, '')
    .replace(/[\s-]+/g, '_');
  return HEADER_ALIASES[key] ?? null;
}

/** Part numbers are matched ignoring separators and case. */
export function normalizePartNumber(raw: string): string {
  return raw.replace(/[\s\-._/]/g, '').toUpperCase();
}

/** Parses `250`, `$250.00`, `1,250.50`, `250.00 MXN`. */
export function parsePrice(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.,-]/g, '').replace(/,/g, '');
  if (cleaned === '' || cleaned === '-') return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100) / 100;
}

/** Parses a year, rejecting Excel's `2,017` and two-digit years. */
export function parseYear(raw: string): number | null {
  const cleaned = raw.replace(/[^\d]/g, '');
  if (cleaned.length !== 4) return null;
  const year = Number(cleaned);
  return year >= 1900 && year <= new Date().getFullYear() + 2 ? year : null;
}

const CONDITION_ALIASES: Record<string, Condition> = {
  new: 'NEW_OEM',
  nuevo: 'NEW_OEM',
  new_oem: 'NEW_OEM',
  used: 'USED_OEM_A',
  usado: 'USED_OEM_A',
  a: 'USED_OEM_A',
  grade_a: 'USED_OEM_A',
  used_oem_a: 'USED_OEM_A',
  b: 'USED_OEM_B',
  grade_b: 'USED_OEM_B',
  used_oem_b: 'USED_OEM_B',
  c: 'USED_OEM_C',
  grade_c: 'USED_OEM_C',
  used_oem_c: 'USED_OEM_C',
  for_parts: 'FOR_PARTS_ONLY',
  parts_only: 'FOR_PARTS_ONLY',
  core: 'FOR_PARTS_ONLY',
  chatarra: 'FOR_PARTS_ONLY',
};

export function parseCondition(raw: string): Condition | null {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (CONDITION_ALIASES[key]) return CONDITION_ALIASES[key];
  const upper = raw.trim().toUpperCase();
  return (CONDITION_VALUES as readonly string[]).includes(upper) ? (upper as Condition) : null;
}

/**
 * Parses a yard inventory CSV into validated, normalised rows.
 *
 * Invalid rows never abort the import — they are collected in `errors` so the
 * yard can be shown exactly which lines need fixing.
 */
export function parseInventoryCsv(text: string): ParseResult {
  const table = parseCsv(text);
  const errors: RowError[] = [];
  const warnings: Array<{ row: number; message: string }> = [];
  const rows: NormalizedRow[] = [];

  if (table.length === 0) {
    return { rows, errors: [{ row: 0, field: 'file', message: 'Empty file', raw: {} }], warnings };
  }

  const headers = table[0].map(canonicalizeHeader);
  const missing = REQUIRED.filter((required) => !headers.includes(required));
  if (missing.length > 0) {
    return {
      rows,
      errors: [
        {
          row: 1,
          field: 'header',
          message: `Missing required column(s): ${missing.join(', ')}`,
          raw: {},
        },
      ],
      warnings,
    };
  }

  const seen = new Set<string>();

  for (let r = 1; r < table.length; r++) {
    const cells = table[r];
    const rowNumber = r + 1; // 1-based, counting the header
    const raw: RawRow = {};

    headers.forEach((canonical, index) => {
      if (canonical) raw[canonical] = (cells[index] ?? '').trim();
    });

    const rowErrors: RowError[] = [];
    const fail = (field: string, message: string) =>
      rowErrors.push({ row: rowNumber, field, message, raw });

    const oemPartNumber = (raw.oemPartNumber ?? '').trim();
    if (!oemPartNumber) fail('oemPartNumber', 'OEM part number is required');

    const partName = (raw.partName ?? '').trim();
    if (!partName) fail('partName', 'Part name is required');

    const make = normalizeMake(raw.make ?? '');
    if (!make) fail('make', 'Make is required');

    const model = normalizeModel(raw.model ?? '');
    if (!model) fail('model', 'Model is required');

    const year = parseYear(raw.year ?? '');
    if (year === null) fail('year', `Invalid model year: "${raw.year ?? ''}"`);

    const condition = parseCondition(raw.condition ?? 'USED_OEM_A');
    if (condition === null) fail('condition', `Unknown condition: "${raw.condition ?? ''}"`);

    const price = parsePrice(raw.price ?? '');
    if (price === null) fail('price', `Invalid price: "${raw.price ?? ''}"`);

    let quantity = 1;
    if (raw.quantity !== undefined && raw.quantity !== '') {
      const parsed = Number(raw.quantity.replace(/[^\d]/g, ''));
      if (!Number.isInteger(parsed) || parsed < 1) {
        fail('quantity', `Invalid quantity: "${raw.quantity}"`);
      } else {
        quantity = parsed;
      }
    }

    const htsCode = raw.htsCode ? normalizeHtsCode(raw.htsCode) || null : null;

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }

    const normalizedPartNumber = normalizePartNumber(oemPartNumber);
    const rowKey = dedupeKey(make, model, year!, normalizedPartNumber);

    if (seen.has(rowKey)) {
      warnings.push({
        row: rowNumber,
        message: `Duplicate of an earlier row (${make} ${model} ${year} ${normalizedPartNumber}) — skipped`,
      });
      continue;
    }
    seen.add(rowKey);

    const prohibited = htsCode ? isProhibited(htsCode) : false;
    if (prohibited) {
      warnings.push({
        row: rowNumber,
        message: `HTS ${htsCode} is prohibited from cross-border sale — listing will be blocked at checkout`,
      });
    }

    rows.push({
      oemPartNumber,
      normalizedPartNumber,
      partName,
      make,
      model,
      year: year!,
      condition: condition!,
      price: price!,
      binLocation: raw.binLocation?.trim() || null,
      htsCode,
      quantity,
      isProhibited: prohibited,
      rowKey,
    });
  }

  return { rows, errors, warnings };
}

/** Listing title used when a yard export has no explicit title. */
export function listingTitle(row: NormalizedRow): string {
  return `${row.partName} for ${row.year} ${row.make} ${row.model}`;
}
