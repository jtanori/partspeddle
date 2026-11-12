/**
 * Bilingual (EN/ES) automotive terminology for search (Issue #7).
 *
 * Mexican yards describe parts in Spanish; US/CA buyers search in English.
 * Typesense expands these synonym groups so "defensa Rav4 2017" matches a
 * listing titled "Front Bumper Cover".
 *
 * Every group is bidirectional by construction: Typesense synonyms are
 * one-way unless `locale`/`symbols` are involved, so the indexer registers
 * both directions.
 */

/** Canonical part categories with their EN/ES surface forms. */
export interface SynonymGroup {
  id: string;
  /** Canonical English category name. */
  canonical: string;
  terms: string[];
}

export const SYNONYM_GROUPS: SynonymGroup[] = [
  // One canonical per concept: "Front Bumper Cover" is a *surface form* of
  // Bumper, not a separate category — otherwise "defensa" and "Front Bumper
  // Cover" would resolve to different canonicals and never match.
  {
    id: 'bumper',
    canonical: 'Bumper',
    terms: [
      'bumper',
      'defensa',
      'parachoques',
      'paragolpes',
      'fascia',
      'front bumper cover',
      'front bumper',
      'defensa delantera',
      'bumper delantero',
      'fascia delantera',
      'rear bumper cover',
      'rear bumper',
      'defensa trasera',
      'bumper trasero',
    ],
  },
  { id: 'fender', canonical: 'Fender', terms: ['fender', 'salpicadera', 'aleta', 'guardafango'] },
  { id: 'hood', canonical: 'Hood', terms: ['hood', 'cofre', 'capó', 'capot'] },
  { id: 'door', canonical: 'Door', terms: ['door', 'puerta', 'portezuela'] },
  {
    id: 'headlight',
    canonical: 'Headlight',
    terms: ['headlight', 'faro', 'faros', 'farol', 'headlamp'],
  },
  {
    id: 'taillight',
    canonical: 'Taillight',
    terms: ['taillight', 'calavera', 'luz trasera', 'tail lamp'],
  },
  {
    id: 'mirror',
    canonical: 'Side Mirror',
    terms: ['side mirror', 'espejo lateral', 'espejo', 'mirror'],
  },
  { id: 'windshield', canonical: 'Windshield', terms: ['windshield', 'parabrisas', 'medallón'] },
  { id: 'grille', canonical: 'Grille', terms: ['grille', 'parrilla', 'bigotera'] },
  { id: 'radiator', canonical: 'Radiator', terms: ['radiator', 'radiador'] },
  { id: 'alternator', canonical: 'Alternator', terms: ['alternator', 'alternador'] },
  { id: 'starter', canonical: 'Starter', terms: ['starter', 'marcha', 'marchante', 'arrancador'] },
  {
    id: 'brake-pads',
    canonical: 'Brake Pads',
    terms: ['brake pads', 'pastillas de freno', 'balatas', 'balata'],
  },
  {
    id: 'brake-disc',
    canonical: 'Brake Disc',
    terms: ['brake disc', 'rotor', 'disco de freno', 'discos'],
  },
  {
    id: 'strut',
    canonical: 'Strut',
    terms: ['strut', 'amortiguador', 'shock absorber', 'suspension'],
  },
  {
    id: 'control-arm',
    canonical: 'Control Arm',
    terms: ['control arm', 'brazo de control', 'horquilla'],
  },
  {
    id: 'tie-rod',
    canonical: 'Tie Rod',
    terms: ['tie rod', 'terminal de direccion', 'barra de direccion'],
  },
  { id: 'engine', canonical: 'Engine', terms: ['engine', 'motor', 'motores', 'complete engine'] },
  {
    id: 'transmission',
    canonical: 'Transmission',
    terms: ['transmission', 'transmision', 'caja de velocidades', 'gearbox'],
  },
  { id: 'clutch', canonical: 'Clutch', terms: ['clutch', 'cloch', 'embrague', 'clutch kit'] },
  { id: 'water-pump', canonical: 'Water Pump', terms: ['water pump', 'bomba de agua'] },
  {
    id: 'fuel-pump',
    canonical: 'Fuel Pump',
    terms: ['fuel pump', 'bomba de gasolina', 'bomba de combustible'],
  },
  {
    id: 'ac-compressor',
    canonical: 'AC Compressor',
    terms: ['ac compressor', 'compresor de aire', 'compresor', 'aire acondicionado'],
  },
  {
    id: 'ecu',
    canonical: 'ECU',
    terms: ['ecu', 'computadora', 'pcm', 'engine computer', 'modulo'],
  },
  {
    id: 'catalytic-converter',
    canonical: 'Catalytic Converter',
    terms: ['catalytic converter', 'catalizador', 'convertidor catalitico', 'catalitic'],
  },
  { id: 'airbag', canonical: 'Airbag', terms: ['airbag', 'bolsa de aire', 'air bag'] },
  { id: 'battery', canonical: 'Battery', terms: ['battery', 'bateria', 'acumulador'] },
  { id: 'wheel', canonical: 'Wheel', terms: ['wheel', 'rin', 'rines', 'rim', 'wheel rim'] },
  { id: 'tire', canonical: 'Tire', terms: ['tire', 'llanta', 'neumatico', 'goma'] },
  { id: 'seat', canonical: 'Seat', terms: ['seat', 'asiento', 'silla'] },
  {
    id: 'door-handle',
    canonical: 'Door Handle',
    terms: ['door handle', 'manija', 'manija de puerta'],
  },
  {
    id: 'window-switch',
    canonical: 'Window Switch',
    terms: [
      'window switch',
      'switch de vidrio',
      'interruptor de ventana',
      'elevador de vidrio',
      'master window switch',
    ],
  },
];

/** A Typesense synonym item ready for the collection schema. */
export interface TypesenseSynonym {
  id: string;
  synonyms: string[];
}

/**
 * Expands every group into a flat Typesense synonym entry.
 *
 * `id`s are stable so re-indexing updates in place rather than duplicating.
 */
export function buildTypesenseSynonyms(
  groups: SynonymGroup[] = SYNONYM_GROUPS,
): TypesenseSynonym[] {
  return groups.map((group) => ({
    id: group.id,
    synonyms: dedupeTerms([group.canonical, ...group.terms]),
  }));
}

function dedupeTerms(terms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const term of terms) {
    const normalized = normalizeTerm(term);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

/**
 * Lower-cases, strips diacritics and collapses whitespace.
 *
 * "Capó" and "capo" must be the same token or Spanish searches miss.
 */
export function normalizeTerm(term: string): string {
  return term
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * term -> canonical category, for query understanding and analytics.
 *
 * A surface form may appear in several groups (e.g. "bumper" is both the
 * generic category and part of "Front Bumper Cover"). The *first* group wins
 * so the mapping is deterministic and single-word terms resolve to the
 * generic category rather than whichever specific group was declared last.
 */
export function buildTermIndex(groups: SynonymGroup[] = SYNONYM_GROUPS): Map<string, string> {
  const index = new Map<string, string>();
  for (const group of groups) {
    for (const term of dedupeTerms([group.canonical, ...group.terms])) {
      if (!index.has(term)) index.set(term, group.canonical);
    }
  }
  return index;
}

const TERM_INDEX = buildTermIndex();

/** Resolves a free-text part name to its canonical English category. */
export function canonicalizePartTerm(term: string): string | null {
  return TERM_INDEX.get(normalizeTerm(term)) ?? null;
}

/**
 * True when two surface forms describe the same part in either language.
 *
 * Resolution is per-term first ("defensa" -> Bumper). If a term is a phrase
 * that is not itself an index key, each word is resolved and the pair matches
 * when the sets overlap — so "Front Bumper Cover" (whose exact phrase *is*
 * indexed) and "defensa delantera" both resolve to Bumper.
 */
export function areSynonyms(a: string, b: string): boolean {
  const resolve = (term: string): Set<string> => {
    const normalized = normalizeTerm(term);
    const direct = TERM_INDEX.get(normalized);
    if (direct) return new Set([direct]);

    const canonical = new Set<string>();
    for (const word of normalized.split(' ')) {
      const hit = TERM_INDEX.get(word);
      if (hit) canonical.add(hit);
    }
    return canonical;
  };

  const left = resolve(a);
  const right = resolve(b);
  if (left.size === 0 || right.size === 0) return false;

  for (const term of left) {
    if (right.has(term)) return true;
  }
  return false;
}
