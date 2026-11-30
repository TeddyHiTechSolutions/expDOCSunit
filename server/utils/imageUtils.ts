import crypto from 'crypto';

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export function normalizeMimeType(mime: string | undefined | null): string {
  const m = String(mime || '').trim().toLowerCase();
  if (m === 'image/jpg' || m === 'image/pjpeg') return 'image/jpeg';
  if (m === 'image/x-png') return 'image/png';
  return m;
}

export function detectImageMimeFromBuffer(buf: Buffer): string | null {
  if (!buf || buf.length < 4) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // GIF: "GIF87a" or "GIF89a"
  if (buf.length >= 6) {
    const hdr = buf.subarray(0, 6).toString('ascii');
    if (hdr === 'GIF87a' || hdr === 'GIF89a') {
      return 'image/gif';
    }
  }

  return null;
}

export function validateImageBuffer(
  buf: Buffer,
  declaredMime?: string | null
): { ok: true; mimeType: string; sizeBytes: number } | { ok: false; error: string } {
  if (!buf || buf.length === 0) {
    return { ok: false, error: 'Image file is empty.' };
  }
  if (buf.length > MAX_IMAGE_SIZE_BYTES) {
    return { ok: false, error: 'Image exceeds the maximum allowed size of 5 MB.' };
  }

  const normalizedDeclared = normalizeMimeType(declaredMime);
  const detected = detectImageMimeFromBuffer(buf);

  if (!detected) {
    return {
      ok: false,
      error: 'Unsupported or corrupted image file. Only valid PNG, JPG/JPEG, WebP, and GIF images are allowed.',
    };
  }

  if (normalizedDeclared && ALLOWED_IMAGE_MIME_TYPES.has(normalizedDeclared) && normalizedDeclared !== detected) {
    // Trust actual image signature to preserve real format & MIME type
    return { ok: true, mimeType: detected, sizeBytes: buf.length };
  }

  if (normalizedDeclared && !ALLOWED_IMAGE_MIME_TYPES.has(normalizedDeclared)) {
    return {
      ok: false,
      error: 'Unsupported image format. Only PNG, JPG/JPEG, WebP, and GIF images are allowed.',
    };
  }

  return { ok: true, mimeType: detected, sizeBytes: buf.length };
}

export function sanitizeImageFileName(name: string | undefined | null, mimeType: string): string {
  const extByMime: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
  };
  const raw = String(name || 'image').trim();
  const base = raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180) || 'image';
  const expectedExt = extByMime[mimeType] || '.png';
  if (/\.(png|jpe?g|webp|gif)$/i.test(base)) {
    return base;
  }
  return `${base}${expectedExt}`;
}

export function parseDataImageUrl(
  dataUrl: string
): { buffer: Buffer; mimeType: string; fileName: string } | null {
  if (!dataUrl.startsWith('data:image/')) return null;
  if (dataUrl.startsWith('data:image/svg+xml')) return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
  if (!match) return null;
  try {
    const buffer = Buffer.from(match[2], 'base64');
    const validated = validateImageBuffer(buffer, match[1]);
    if (!validated.ok) return null;
    return {
      buffer,
      mimeType: validated.mimeType,
      fileName: sanitizeImageFileName('uploaded_image', validated.mimeType),
    };
  } catch {
    return null;
  }
}

export function parseAppImageIdFromUrl(url: string | null | undefined): number | null {
  if (!url) return null;
  const m = String(url).match(/^\/api\/images\/(\d+)(?:\?.*)?$/);
  return m ? Number(m[1]) : null;
}

export function parseCompanyLogoIdFromUrl(url: string | null | undefined): number | null {
  if (!url) return null;
  const m = String(url).match(/^\/api\/companies\/(\d+)\/logo(?:\?.*)?$/);
  return m ? Number(m[1]) : null;
}

export function parseProductImageIdFromUrl(url: string | null | undefined): number | null {
  if (!url) return null;
  const m = String(url).match(/^\/api\/products\/(\d+)\/image(?:\?.*)?$/);
  return m ? Number(m[1]) : null;
}

export function parseDocumentAttachmentIdFromUrl(url: string | null | undefined): number | null {
  if (!url) return null;
  const m = String(url).match(/^\/api\/documents\/attachments\/(\d+)(?:\?.*)?$/);
  return m ? Number(m[1]) : null;
}

export function buildImageEtag(buf: Buffer, versionHint?: string | number | null): string {
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
  return versionHint ? `"${hash}-${versionHint}"` : `"${hash}"`;
}
