import { describe, expect, it } from 'vitest';
import {
  ImageValidationError,
  MAX_PHOTOS_PER_UPLOAD,
  MAX_UPLOAD_BYTES,
  RENDITIONS,
  THUMBNAIL_MAX_EDGE,
  detectImageType,
  fitInside,
  planRenditions,
  validateUpload,
  watermarkPlacement,
} from './derive';

/** Builds a tiny byte buffer with the given magic number. */
function header(bytes: number[], length = 32): Uint8Array {
  const out = new Uint8Array(length);
  bytes.forEach((b, i) => (out[i] = b));
  return out;
}

const JPEG = header([0xff, 0xd8, 0xff, 0xe0]);
const PNG = header([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = header([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

describe('image type detection', () => {
  it('sniffs JPEG, PNG and WebP from magic bytes', () => {
    expect(detectImageType(JPEG)).toBe('jpeg');
    expect(detectImageType(PNG)).toBe('png');
    expect(detectImageType(WEBP)).toBe('webp');
  });

  it('rejects non-images regardless of extension', () => {
    expect(detectImageType(header([0x25, 0x50, 0x44, 0x46]))).toBeNull(); // %PDF
    expect(detectImageType(header([0x47, 0x49, 0x46, 0x38]))).toBeNull(); // GIF87
    expect(detectImageType(new Uint8Array([]))).toBeNull();
  });
});

describe('fitInside', () => {
  it('acceptance: a 300px thumbnail fits inside the 300 box', () => {
    expect(THUMBNAIL_MAX_EDGE).toBe(300);
    expect(fitInside(4000, 3000, 300, 300)).toEqual({ width: 300, height: 225 });
  });

  it('preserves aspect ratio in portrait orientation', () => {
    expect(fitInside(3000, 4000, 300, 300)).toEqual({ width: 225, height: 300 });
  });

  it('never upscales a small image', () => {
    expect(fitInside(200, 150, 2048, 2048)).toEqual({ width: 200, height: 150 });
    expect(fitInside(100, 100, 300, 300)).toEqual({ width: 100, height: 100 });
  });

  it('handles extreme panoramas without collapsing to zero', () => {
    const out = fitInside(10000, 10, 300, 300);
    expect(out.width).toBe(300);
    expect(out.height).toBeGreaterThanOrEqual(1);
  });

  it('rejects non-positive dimensions', () => {
    expect(() => fitInside(0, 100, 300, 300)).toThrow(ImageValidationError);
    expect(() => fitInside(100, -1, 300, 300)).toThrow(ImageValidationError);
  });
});

describe('rendition planning', () => {
  it('produces thumb, card and full renditions', () => {
    const plan = planRenditions({
      listingId: 'listing-1',
      photoIndex: 0,
      width: 4000,
      height: 3000,
    });

    expect(plan.map((p) => p.name)).toEqual(['thumb', 'card', 'full']);
    expect(plan[0]).toMatchObject({ width: 300, height: 225 });
    expect(plan[1]).toMatchObject({ width: 800, height: 600 });
    expect(plan[2]).toMatchObject({ width: 2048, height: 1536 });
  });

  it('builds stable, per-photo storage keys', () => {
    const plan = planRenditions({
      listingId: 'listing-1',
      photoIndex: 3,
      width: 1000,
      height: 1000,
    });
    expect(plan[0].storageKey).toBe('listings/listing-1/3/thumb.jpg');
    expect(plan[2].storageKey).toBe('listings/listing-1/3/full.jpg');
  });

  it('uses quality settings from the rendition spec', () => {
    const plan = planRenditions({ listingId: 'l', photoIndex: 0, width: 10, height: 10 });
    expect(plan.find((p) => p.name === 'thumb')?.quality).toBe(80);
    expect(RENDITIONS.every((r) => r.quality > 0 && r.quality <= 100)).toBe(true);
  });

  it('rejects path traversal in the listing id', () => {
    expect(() =>
      planRenditions({ listingId: '../../etc', photoIndex: 0, width: 1, height: 1 }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_LISTING_ID' }) as never);
  });

  it('rejects a negative photo index', () => {
    expect(() => planRenditions({ listingId: 'l', photoIndex: -1, width: 1, height: 1 })).toThrow(
      expect.objectContaining({ code: 'INVALID_PHOTO_INDEX' }) as never,
    );
  });
});

describe('upload validation', () => {
  it('accepts supported formats', () => {
    expect(validateUpload({ bytes: JPEG }).type).toBe('jpeg');
    expect(validateUpload({ bytes: PNG, declaredMime: 'image/png' }).type).toBe('png');
  });

  it('rejects more than 10 photos in one request (acceptance: 10 high-res photos)', () => {
    expect(MAX_PHOTOS_PER_UPLOAD).toBe(10);
    expect(() => validateUpload({ bytes: JPEG, photoCount: 11 })).toThrow(
      expect.objectContaining({ code: 'TOO_MANY_PHOTOS', status: 413 }) as never,
    );
    expect(() => validateUpload({ bytes: JPEG, photoCount: 10 })).not.toThrow();
  });

  it('rejects oversized uploads', () => {
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(() => validateUpload({ bytes: big })).toThrow(
      expect.objectContaining({ code: 'FILE_TOO_LARGE', status: 413 }) as never,
    );
  });

  it('rejects empty and unsupported files', () => {
    expect(() => validateUpload({ bytes: new Uint8Array([]) })).toThrow(
      expect.objectContaining({ code: 'EMPTY_FILE' }) as never,
    );
    expect(() => validateUpload({ bytes: header([0x25, 0x50, 0x44, 0x46]) })).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_TYPE', status: 415 }) as never,
    );
  });

  it('rejects a declared MIME that disagrees with the bytes', () => {
    expect(() => validateUpload({ bytes: PNG, declaredMime: 'image/jpeg' })).toThrow(
      expect.objectContaining({ code: 'MIME_MISMATCH' }) as never,
    );
  });
});

describe('watermark placement', () => {
  it('anchors bottom-right', () => {
    const placement = watermarkPlacement(1200, 900);
    expect(placement.x).toBeGreaterThan(0.9);
    expect(placement.y).toBeGreaterThan(0.9);
  });

  it('scales the mark with the image but stays within bounds', () => {
    expect(watermarkPlacement(300, 300).scale).toBeGreaterThanOrEqual(0.35);
    expect(watermarkPlacement(4000, 3000).scale).toBe(1);
    expect(watermarkPlacement(600, 600).scale).toBeLessThanOrEqual(1);
  });
});
