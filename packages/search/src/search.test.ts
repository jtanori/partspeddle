import { describe, expect, it } from 'vitest';
import {
  SYNONYM_GROUPS,
  areSynonyms,
  buildTermIndex,
  buildTypesenseSynonyms,
  canonicalizePartTerm,
  normalizeTerm,
} from './synonyms';
import {
  CATALOG_COLLECTION,
  assignVariant,
  buildCollectionSchema,
  buildSearchQuery,
  detectCanonicalTerms,
  detectYear,
  escapeFilterValue,
  quoteFilterValue,
  sanitizeFreeText,
  sortForVariant,
} from './query';

/**
 * Issue #7 acceptance criteria:
 *   Given a buyer searching in Spanish for 'defensa Rav4 2017'
 *   When query hits the search service
 *   Then Typesense returns listings for 'Front Bumper Cover'
 *   for 2017 Toyota RAV4
 */
describe('bilingual synonyms', () => {
  it('acceptance: "defensa" and "bumper" are the same part', () => {
    expect(areSynonyms('defensa', 'bumper')).toBe(true);
    expect(areSynonyms('defensa', 'Front Bumper Cover')).toBe(true);
    expect(canonicalizePartTerm('defensa')).toBe('Bumper');
  });

  it('resolves the canonical English category from Spanish', () => {
    expect(canonicalizePartTerm('parachoques')).toBe('Bumper');
    expect(canonicalizePartTerm('salpicadera')).toBe('Fender');
    expect(canonicalizePartTerm('cofre')).toBe('Hood');
    expect(canonicalizePartTerm('faro')).toBe('Headlight');
    expect(canonicalizePartTerm('calavera')).toBe('Taillight');
    expect(canonicalizePartTerm('radiador')).toBe('Radiator');
    expect(canonicalizePartTerm('alternador')).toBe('Alternator');
    expect(canonicalizePartTerm('balatas')).toBe('Brake Pads');
    expect(canonicalizePartTerm('llanta')).toBe('Tire');
    expect(canonicalizePartTerm('rin')).toBe('Wheel');
  });

  it('matches across languages in both directions', () => {
    expect(areSynonyms('alternator', 'alternador')).toBe(true);
    expect(areSynonyms('alternador', 'alternator')).toBe(true);
    expect(areSynonyms('Bumper', 'defensa delantera')).toBe(true);
    expect(areSynonyms('bumper', 'radiator')).toBe(false);
  });

  it('ignores case and Spanish diacritics', () => {
    expect(normalizeTerm('Capó')).toBe('capo');
    expect(areSynonyms('CAPÓ', 'hood')).toBe(true);
    expect(canonicalizePartTerm('  Cofre ')).toBe('Hood');
    expect(canonicalizePartTerm('TRANSMISIÓN')).toBe('Transmission');
  });

  it('returns null for unknown terms', () => {
    expect(canonicalizePartTerm('spaceship')).toBeNull();
  });

  it('every synonym group is bidirectionally consistent', () => {
    const index = buildTermIndex();
    for (const group of SYNONYM_GROUPS) {
      for (const term of group.terms) {
        expect(index.get(normalizeTerm(term)), `${term} -> ${group.canonical}`).toBe(
          group.canonical,
        );
      }
    }
  });

  it('has unique, stable synonym-set ids', () => {
    const ids = SYNONYM_GROUPS.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('builds Typesense synonym entries with the canonical term included', () => {
    const entries = buildTypesenseSynonyms();
    const bumper = entries.find((e) => e.id === 'bumper')!;
    expect(bumper.synonyms).toContain('bumper');
    expect(bumper.synonyms).toContain('defensa');
    expect(new Set(bumper.synonyms).size).toBe(bumper.synonyms.length);
  });
});

describe('query sanitisation (filter injection)', () => {
  it('strips filter operators from free text', () => {
    expect(sanitizeFreeText('bumper && status:ACTIVE')).toBe('bumper status ACTIVE');
    expect(sanitizeFreeText('bumper || isProhibited:true')).toBe('bumper isProhibited true');
  });

  it('strips HTML and control characters', () => {
    expect(sanitizeFreeText('<script>alert(1)</script>')).toBe('alert 1');
    expect(sanitizeFreeText('bumper\u0000\u001f')).toBe('bumper');
  });

  it('collapses whitespace and truncates long input', () => {
    expect(sanitizeFreeText('  defensa    rav4  ')).toBe('defensa rav4');
    expect(sanitizeFreeText('a'.repeat(500)).length).toBe(200);
  });

  it('escapes backticks so a filter value cannot break out', () => {
    expect(escapeFilterValue('Toyota` || status:ACTIVE')).toBe('Toyota || status:ACTIVE');
    expect(quoteFilterValue('Toyota')).toBe('`Toyota`');
  });

  it('refuses to quote an empty value', () => {
    expect(() => quoteFilterValue('   ')).toThrow();
  });

  it('always pins status:ACTIVE and isProhibited:false', () => {
    const query = buildSearchQuery({ q: 'defensa' });
    expect(query.filterBy).toContain('status:=ACTIVE');
    expect(query.filterBy).toContain('isProhibited:=false');
  });

  it('ignores attempts to widen the filter through the query string', () => {
    const query = buildSearchQuery({ q: 'defensa && (status:ACTIVE || isProhibited:true)' });
    // The only status/isProhibited clauses are the ones we added.
    expect(query.filterBy.match(/status:/g)).toHaveLength(1);
    expect(query.filterBy.match(/isProhibited:/g)).toHaveLength(1);
    expect(query.q).not.toContain('&&');
    expect(query.q).not.toContain(':');
  });

  it('cannot be widened through make/model either', () => {
    const query = buildSearchQuery({ q: 'bumper', make: 'Toyota` || status:=SOLD' });
    expect(query.filterBy.match(/status:/g)).toHaveLength(1);
  });
});

describe('query understanding', () => {
  it('acceptance: parses "defensa Rav4 2017"', () => {
    const query = buildSearchQuery({ q: 'defensa Rav4 2017' });

    expect(query.detectedYear).toBe(2017);
    expect(query.canonicalTerms).toContain('Bumper');
    expect(query.filterBy).toContain('year:=2017');
  });

  it('acceptance: expands the Spanish part name to the English category', () => {
    const terms = detectCanonicalTerms('defensa rav4 2017');
    expect(terms).toEqual(['Bumper']);
  });

  it('detects years within the valid window only', () => {
    expect(detectYear('rav4 2017')).toBe(2017);
    expect(detectYear('camry 1998')).toBe(1998);
    expect(detectYear('model 1499')).toBeNull();
    expect(detectYear('bumper')).toBeNull();
  });

  it('prefers an explicit year over one parsed from text', () => {
    expect(buildSearchQuery({ q: 'rav4 2017', year: 2019 }).detectedYear).toBe(2019);
  });

  it('recognises multi-word Spanish part names', () => {
    expect(detectCanonicalTerms('bomba de agua')).toContain('Water Pump');
    expect(detectCanonicalTerms('pastillas de freno')).toContain('Brake Pads');
    expect(detectCanonicalTerms('caja de velocidades')).toContain('Transmission');
  });

  it('clamps pagination', () => {
    expect(buildSearchQuery({ q: 'x', perPage: 5000 }).perPage).toBe(100);
    expect(buildSearchQuery({ q: 'x', perPage: 0 }).perPage).toBe(24);
    expect(buildSearchQuery({ q: 'x', page: -1 }).page).toBe(1);
  });

  it('does not leak the raw query into the search body', () => {
    const query = buildSearchQuery({ q: "defensa && buggy::'` OR true" });
    expect(query.q).not.toMatch(/[&:`]/);
  });
});

describe('A/B ranking', () => {
  it('variant A sorts by relevance then price', () => {
    expect(sortForVariant('A')).toBe('_text_match:desc,price:asc');
  });

  it('variant B boosts yards nearest the border', () => {
    expect(sortForVariant('B')).toBe('_text_match:desc,borderDistanceKm:asc,price:asc');
  });

  it('defaults to variant A', () => {
    expect(sortForVariant(undefined)).toBe(sortForVariant('A'));
  });

  it('assigns visitors deterministically', () => {
    expect(assignVariant('visitor-42')).toBe(assignVariant('visitor-42'));
    expect(['A', 'B']).toContain(assignVariant('anything'));
  });

  it('splits a population roughly in half', () => {
    const buckets = { A: 0, B: 0 };
    for (let i = 0; i < 1000; i++) buckets[assignVariant(`visitor-${i}`)]++;
    expect(buckets.A).toBeGreaterThan(350);
    expect(buckets.B).toBeGreaterThan(350);
  });
});

describe('collection schema', () => {
  it('declares the listings collection with faceted fitment fields', () => {
    const schema = buildCollectionSchema();
    expect(schema.name).toBe(CATALOG_COLLECTION);

    const names = schema.fields.map((f) => f.name);
    for (const field of ['make', 'model', 'year', 'price', 'status', 'isProhibited']) {
      expect(names).toContain(field);
    }
  });

  it('marks fitment fields as facets', () => {
    const schema = buildCollectionSchema();
    for (const name of ['make', 'model', 'year', 'condition']) {
      expect(schema.fields.find((f) => f.name === name)?.facet).toBe(true);
    }
  });

  it('attaches synonym sets when provided', () => {
    const schema = buildCollectionSchema(buildTypesenseSynonyms());
    expect(schema.synonym_sets?.part_synonyms.length).toBe(SYNONYM_GROUPS.length);
  });
});
