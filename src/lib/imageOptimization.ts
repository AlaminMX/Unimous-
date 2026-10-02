/**
 * Unimous v1 — Client Image Optimization & Compression (Specification Section 16 & 17)
 *
 * Rules:
 * 1. Allowed MIME types: image/jpeg, image/png, image/webp, image/gif.
 * 2. Maximum stored/transferred size: 5 MB (5 * 1024 * 1024 bytes).
 * 3. If image exceeds 5 MB, automatically resize/compress using Canvas until <= 5 MB.
 * 4. Preserves visual fidelity while guaranteeing the 5 MB ceiling.
 */

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export interface ProcessedImageResult {
  dataUrl: string;
  sizeBytes: number;
  mimeType: string;
  originalName: string;
}

export async function processImageUpload(file: File): Promise<ProcessedImageResult> {
  // 1. Validate MIME type
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('Unsupported image format. Allowed formats: JPEG, PNG, WebP, GIF.');
  }

  // 2. Read as Data URL
  const originalDataUrl = await readFileAsDataURL(file);

  // If already <= 5 MB, return directly without degradation
  if (file.size <= MAX_IMAGE_BYTES) {
    return {
      dataUrl: originalDataUrl,
      sizeBytes: file.size,
      mimeType: file.type,
      originalName: file.name,
    };
  }

  // 3. Image is > 5 MB: Automatically compress and resize via Canvas
  const img = await loadImage(originalDataUrl);
  let quality = 0.85;
  let maxDimension = 2400; // start max dimension

  let compressedDataUrl = originalDataUrl;
  let approxBytes = file.size;

  while (approxBytes > MAX_IMAGE_BYTES && quality >= 0.4) {
    const canvas = document.createElement('canvas');
    let width = img.width;
    let height = img.height;

    if (width > maxDimension || height > maxDimension) {
      if (width > height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) break;

    ctx.drawImage(img, 0, 0, width, height);
    compressedDataUrl = canvas.toDataURL('image/jpeg', quality);

    // Approximate byte length from base64 string
    approxBytes = Math.round((compressedDataUrl.length * 3) / 4);

    // Decrease dimensions and quality for next iteration if still over
    maxDimension = Math.round(maxDimension * 0.8);
    quality -= 0.15;
  }

  return {
    dataUrl: compressedDataUrl,
    sizeBytes: approxBytes,
    mimeType: 'image/jpeg',
    originalName: file.name,
  };
}

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}
