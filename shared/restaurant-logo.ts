import { z } from 'zod';

export const logoLimits = { min: 64, max: 512, inputMax: 2048, bytes: 1310720 } as const;
export const logoUpload = z
  .string()
  .min(1)
  .max(Math.ceil(logoLimits.bytes / 3) * 4);
export const permittedLogoInputs = ['image/png', 'image/jpeg', 'image/webp'] as const;

const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const ancillary = new Set(['sRGB', 'pHYs', 'gAMA', 'cHRM', 'sBIT']);

function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

export async function validateRestaurantLogo(encoded: string) {
  const invalid = () => new Error('El logotipo debe ser un PNG válido de 64 a 512 px por lado.');
  if (!logoUpload.safeParse(encoded).success || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
    throw invalid();
  const bytes = Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0));
  if (bytes.length > logoLimits.bytes || !signature.every((byte, i) => bytes[i] === byte))
    throw invalid();

  const view = new DataView(bytes.buffer);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let rowBytes = 0;
  let height = 0;
  let ended = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length) throw invalid();
    const type = String.fromCharCode(...bytes.subarray(offset + 4, start));
    const data = bytes.subarray(start, end);
    if (crc32(bytes.subarray(offset + 4, end)) !== view.getUint32(end)) throw invalid();
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13) throw invalid();
      const width = view.getUint32(start);
      height = view.getUint32(start + 4);
      const channels = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0;
      if (
        [width, height].some((value) => value < logoLimits.min || value > logoLimits.max) ||
        data[8] !== 8 ||
        !channels ||
        data[10] ||
        data[11] ||
        data[12]
      )
        throw invalid();
      rowBytes = width * channels + 1;
    } else if (type === 'IDAT') {
      chunks.push(data);
    } else if (type === 'IEND' && length === 0 && end + 4 === bytes.length) {
      ended = true;
      break;
    } else if (!ancillary.has(type) || length > 64 || chunks.length) {
      throw invalid();
    }
    offset = end + 4;
  }
  if (!ended || !chunks.length) throw invalid();
  const reader = new Blob(chunks)
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader();
  let decoded = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      if (decoded + part.value.length > rowBytes * height) throw invalid();
      for (
        let i = (rowBytes - (decoded % rowBytes)) % rowBytes;
        i < part.value.length;
        i += rowBytes
      )
        if (part.value[i] > 4) throw invalid();
      decoded += part.value.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  if (decoded !== rowBytes * height) throw invalid();
  return bytes;
}
