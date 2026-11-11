/**
 * Image pipeline planning (Issue #5).
 *
 * The CPU-heavy pixel work happens in the Rust engine (:5006), but the
 * *decisions* — which renditions to produce, how big, at what quality, and
 * what the storage keys look like — are pure and live here so they are
 * testable and shared with the web uploader.
 */

/** Thumbnail target from the acceptance criteria. */
export const THUMBNAIL_MAX_EDGE = 300;

/** Renditions produced for every uploaded photo. */
export interface RenditionSpec {
  name: 'thumb' | 'card' | 'full';
  maxWidth: number;
  maxHeight: number;
  quality: number;
  format: 'jpeg' | 'webp';
}

export const RENDITIONS: RenditionSpec[] = [
  { name: 'thumb', maxWidth: 300, maxHeight: 300, quality: 80, format: 'jpeg' },
  { name: 'card', maxWidth: 800, maxHeight: 800, quality: 82, format: 'jpeg' },
  { name: 'full', maxWidth: 2048, maxHeight: 2048, quality: 85, format: 'jpeg' },
];

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB per photo
export const MAX_PHOTOS_PER_UPLOAD = 10;
export const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export class ImageValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = 'ImageValidationError';
  }
}

/** Magic-byte sniffing — never trust the client-supplied Content-Type. */
export function detectImageType(bytes: Uint8Array): 'jpeg' | 'png' | 'webp' | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((byte, i) => bytes[i] === byte)) return 'png';

  // WEBP: "RIFF" .... "WEBP"
  const riff = [0x52, 0x49, 0x46, 0x46];
  const webp = [0x57, 0x45, 0x42, 0x50];
  if (
    riff.every((byte, i) => bytes[i] === byte) &&
    webp.every((byte, i) => bytes[8 + i] === byte)
  ) {
    return 'webp';
  }

  return null;
}

/**
 * Scales `width`x`height` to fit inside a box, preserving aspect ratio and
 * never upscaling (a 200px photo must not be stretched to 2048px).
 */
export function fitInside(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    throw new ImageValidationError('INVALID_DIMENSIONS', 'Image dimensions must be positive');
  }
  if (width <= maxWidth && height <= maxHeight) return { width, height };

  const scale = Math.min(maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface PlannedRendition extends RenditionSpec {
  width: number;
  height: number;
  storageKey: string;
}

/**
 * Builds the derivation plan for one photo.
 *
 * Keys are content-addressed by listing id + photo index so re-uploading a
 * photo replaces the rendition instead of orphaning the old one.
 */
export function planRenditions(input: {
  listingId: string;
  photoIndex: number;
  width: number;
  height: number;
  renditions?: RenditionSpec[];
}): PlannedRendition[] {
  const { listingId, photoIndex, width, height, renditions = RENDITIONS } = input;

  if (!Number.isInteger(photoIndex) || photoIndex < 0) {
    throw new ImageValidationError(
      'INVALID_PHOTO_INDEX',
      'photoIndex must be a non-negative integer',
    );
  }
  if (!/^[A-Za-z0-9_-]+$/.test(listingId)) {
    // Guards against path traversal via a crafted listing id.
    throw new ImageValidationError('INVALID_LISTING_ID', 'listingId contains invalid characters');
  }

  return renditions.map((spec) => {
    const size = fitInside(width, height, spec.maxWidth, spec.maxHeight);
    return {
      ...spec,
      width: size.width,
      height: size.height,
      storageKey: `listings/${listingId}/${photoIndex}/${spec.name}.${spec.format === 'jpeg' ? 'jpg' : spec.format}`,
    };
  });
}

/** Validates an upload before any bytes are decoded. */
export function validateUpload(input: {
  bytes: Uint8Array;
  declaredMime?: string;
  photoCount?: number;
}): { type: 'jpeg' | 'png' | 'webp' } {
  const { bytes, declaredMime, photoCount = 1 } = input;

  if (photoCount > MAX_PHOTOS_PER_UPLOAD) {
    throw new ImageValidationError(
      'TOO_MANY_PHOTOS',
      `At most ${MAX_PHOTOS_PER_UPLOAD} photos per upload`,
      413,
    );
  }

  if (bytes.byteLength === 0) {
    throw new ImageValidationError('EMPTY_FILE', 'Uploaded file is empty');
  }

  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new ImageValidationError(
      'FILE_TOO_LARGE',
      `Photos must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller`,
      413,
    );
  }

  const type = detectImageType(bytes);
  if (!type) {
    throw new ImageValidationError(
      'UNSUPPORTED_TYPE',
      'Only JPEG, PNG and WebP images are accepted',
      415,
    );
  }

  // A declared type that disagrees with the bytes is a lie; trust the bytes.
  if (declaredMime && declaredMime !== `image/${type}`) {
    throw new ImageValidationError(
      'MIME_MISMATCH',
      `Declared ${declaredMime} but the file is image/${type}`,
      415,
    );
  }

  return { type };
}

/**
 * Watermark anchor for a given size, as a 0..1 relative position.
 *
 * Bottom-right keeps the yard's verification token clear of the part itself.
 */
export function watermarkPlacement(
  width: number,
  height: number,
): {
  x: number;
  y: number;
  scale: number;
} {
  // Scale the mark with the image so it stays legible but unobtrusive.
  const scale = Math.min(1, Math.max(0.35, width / 1200));
  return {
    x: 0.98,
    y: 0.98,
    scale: Number(scale.toFixed(3)),
  };
}
