import { describe, expect, it } from 'vitest';
import {
  listingTitle,
  normalizePartNumber,
  parseCondition,
  parseCsv,
  parseInventoryCsv,
  parsePrice,
  parseYear,
} from './inventory';

const HEADER = 'oem_part_number,part_name,make,model,year,condition,price,bin_location';

describe('CSV parsing', () => {
  it('handles quoted fields containing commas and quotes', () => {
    const rows = parseCsv('a,b\n"x, y","he said ""hi"""\n');
    expect(rows).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
    ]);
  });

  it('strips a UTF-8 BOM and normalises CRLF', () => {
    expect(parseCsv('\uFEFFa,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('handles quoted fields containing newlines', () => {
    expect(parseCsv('a,b\n"line1\nline2",2\n')).toEqual([
      ['a', 'b'],
      ['line1\nline2', '2'],
    ]);
  });

  it('ignores blank trailing lines', () => {
    expect(parseCsv('a,b\n1,2\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('field normalisation', () => {
  it('strips separators from part numbers', () => {
    expect(normalizePartNumber('16400-0P190')).toBe('164000P190');
    expect(normalizePartNumber('52119 0R050')).toBe('521190R050');
    expect(normalizePartNumber('84820.aa.070')).toBe('84820AA070');
  });

  it('parses prices in several formats', () => {
    expect(parsePrice('250')).toBe(250);
    expect(parsePrice('250.00')).toBe(250);
    expect(parsePrice('$1,250.50')).toBe(1250.5);
    expect(parsePrice('45.00 MXN')).toBe(45);
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('abc')).toBeNull();
    expect(parsePrice('-5')).toBeNull();
  });

  it('parses years and rejects malformed ones', () => {
    expect(parseYear('2017')).toBe(2017);
    expect(parseYear('2,017')).toBe(2017);
    expect(parseYear('17')).toBeNull();
    expect(parseYear('3017')).toBeNull();
    expect(parseYear('n/a')).toBeNull();
  });

  it('maps the condition vocabulary, including Spanish', () => {
    expect(parseCondition('Used')).toBe('USED_OEM_A');
    expect(parseCondition('usado')).toBe('USED_OEM_A');
    expect(parseCondition('A')).toBe('USED_OEM_A');
    expect(parseCondition('Grade B')).toBe('USED_OEM_B');
    expect(parseCondition('c')).toBe('USED_OEM_C');
    expect(parseCondition('New')).toBe('NEW_OEM');
    expect(parseCondition('nuevo')).toBe('NEW_OEM');
    expect(parseCondition('parts only')).toBe('FOR_PARTS_ONLY');
    expect(parseCondition('chatarra')).toBe('FOR_PARTS_ONLY');
    expect(parseCondition('banana')).toBeNull();
  });
});

describe('parseInventoryCsv', () => {
  it('acceptance: imports the sample yard file', () => {
    const csv = [
      HEADER,
      '52119-0R050,Front Bumper Cover,TOYOTA,RAV4,2017,Used,250.00,ROW-14-B',
      '16400-0P190,Radiator,TOYOTA,CAMRY,2018,Used,120.00,ROW-02-A',
      '84820-AA070,Master Window Switch,TOYOTA,COROLLA,2015,Used,45.00,BIN-402',
    ].join('\n');

    const { rows, errors } = parseInventoryCsv(csv);

    expect(errors).toEqual([]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      oemPartNumber: '52119-0R050',
      normalizedPartNumber: '521190R050',
      partName: 'Front Bumper Cover',
      make: 'TOYOTA',
      model: 'RAV4',
      year: 2017,
      condition: 'USED_OEM_A',
      price: 250,
      binLocation: 'ROW-14-B',
      quantity: 1,
      isProhibited: false,
    });
  });

  it('accepts Spanish headers from Mexican yard exports', () => {
    const csv =
      'numero_de_parte,descripcion,marca,modelo,anio,condicion,precio\n16400-0P190,Radiador,Nissan,Sentra,2019,usado,"1,100"';
    const { rows, errors } = parseInventoryCsv(csv);

    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({
      make: 'NISSAN',
      model: 'SENTRA',
      year: 2019,
      condition: 'USED_OEM_A',
      price: 1100,
    });
  });

  it('reports a missing-header error rather than throwing', () => {
    const { rows, errors } = parseInventoryCsv('foo,bar\n1,2');
    expect(rows).toEqual([]);
    expect(errors[0].field).toBe('header');
    expect(errors[0].message).toContain('make');
  });

  it('collects per-row errors without aborting the import', () => {
    const csv = [
      HEADER,
      '11111,Bumper,TOYOTA,RAV4,2017,Used,250',
      ',Missing part number,TOYOTA,RAV4,2017,Used,100',
      '22222,No price,TOYOTA,RAV4,2017,Used,',
      '33333,Bad year,TOYOTA,RAV4,17,Used,100',
      '44444,Bad condition,TOYOTA,RAV4,2017,banana,100',
      '55555,Okay part,TOYOTA,RAV4,2017,Used,100',
    ].join('\n');

    const { rows, errors } = parseInventoryCsv(csv);

    expect(rows).toHaveLength(2);
    expect(errors.map((e) => e.field).sort()).toEqual([
      'condition',
      'oemPartNumber',
      'price',
      'year',
    ]);
    // Row numbers are 1-based and count the header line.
    expect(errors.find((e) => e.field === 'year')?.row).toBe(5);
  });

  it('flags duplicate part/vehicle rows and skips them', () => {
    const csv = [
      HEADER,
      '11111,Bumper,TOYOTA,RAV4,2017,Used,250',
      '11111,Bumper,TOYOTA,RAV4,2017,Used,260',
    ].join('\n');

    const { rows, warnings } = parseInventoryCsv(csv);
    expect(rows).toHaveLength(1);
    expect(warnings[0].message).toContain('Duplicate');
  });

  it('treats part-number formatting differences as duplicates', () => {
    const csv = [
      HEADER,
      '16400-0P190,Radiator,TOYOTA,CAMRY,2018,Used,120',
      '164000P190,Radiator,TOYOTA,CAMRY,2018,Used,120',
    ].join('\n');

    const { rows, warnings } = parseInventoryCsv(csv);
    expect(rows).toHaveLength(1);
    expect(warnings).toHaveLength(1);
  });

  it('marks prohibited HTS codes from the CSV', () => {
    const csv = [
      `${HEADER},hts_code`,
      '11111,Catalytic Converter,TOYOTA,CAMRY,2018,Used,400,ROW-1,8421.39',
      '22222,Bumper,TOYOTA,RAV4,2018,Used,250,ROW-2,8708.29',
    ].join('\n');

    const { rows, warnings } = parseInventoryCsv(csv);

    expect(rows[0].isProhibited).toBe(true);
    expect(rows[0].htsCode).toBe('8421.39');
    expect(rows[1].isProhibited).toBe(false);
    expect(warnings[0].message).toContain('prohibited from cross-border sale');
  });

  it('normalises make/model casing and spacing', () => {
    const csv = [HEADER, '11111,Bumper, toyota ," rav4  ",2017,Used,250'].join('\n');
    const { rows } = parseInventoryCsv(csv);
    expect(rows[0].make).toBe('TOYOTA');
    expect(rows[0].model).toBe('RAV4');
  });

  it('reports an empty file instead of crashing', () => {
    const { rows, errors } = parseInventoryCsv('');
    expect(rows).toEqual([]);
    expect(errors[0].message).toBe('Empty file');
  });

  it('builds a listing title', () => {
    const csv = [HEADER, '52119-0R050,Front Bumper Cover,TOYOTA,RAV4,2017,Used,250'].join('\n');
    const { rows } = parseInventoryCsv(csv);
    expect(listingTitle(rows[0])).toBe('Front Bumper Cover for 2017 TOYOTA RAV4');
  });
});
