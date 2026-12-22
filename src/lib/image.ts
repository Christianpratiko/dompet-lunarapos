const MAX_INPUT_BYTES = 15 * 1024 * 1024;
const MAX_DIMENSION = 1600;

/** Reads a user-picked image, downscales it, and returns a JPEG data URL for the AI endpoint. */
export async function fileToImageDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File harus berupa gambar.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Ukuran gambar maksimal 15 MB.');
  }

  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    const { promise: loaded, resolve, reject } = Promise.withResolvers<void>();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
    img.src = url;
    await loaded;

    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!width || !height) throw new Error('Gambar tidak dapat dibaca.');

    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const outW = Math.max(1, Math.round(width * scale));
    const outH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
