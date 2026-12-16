import { create, type QRCode } from 'qrcode';
import { canvasPng } from './logo-file';

export const qrMargin = 4;
const exportPixelsPerModule = 16;

export function menuQrMatrix(url: string) {
  return create(url, { errorCorrectionLevel: 'H' }).modules;
}

export function logoWindow(matrix: QRCode['modules']) {
  const size = matrix.size;
  const maxWidth = Math.floor(size * 0.18);
  const center = (size - 1) / 2;
  for (let width = maxWidth; width >= 5; width--) {
    const start = Math.round(center - (width - 1) / 2);
    // Keep the entire backing box clear of finder, timing and alignment patterns.
    for (let radius = 0; radius <= Math.floor(size * 0.16); radius++) {
      for (let y = -radius; y <= radius; y++) {
        for (let x = -radius; x <= radius; x++) {
          if (Math.max(Math.abs(x), Math.abs(y)) !== radius) continue;
          const row = start + y;
          const col = start + x;
          if (row < 0 || col < 0 || row + width > size || col + width > size) continue;
          let safe = true;
          for (let dy = 0; dy < width && safe; dy++)
            for (let dx = 0; dx < width; dx++)
              if (matrix.isReserved(row + dy, col + dx)) {
                safe = false;
                break;
              }
          if (safe) return { x: col, y: row, width };
        }
      }
    }
  }
  return null;
}

function readImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('No se pudo cargar la imagen.'));
    image.src = url;
  });
}

async function logoPng(url: string) {
  const image = await readImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo dibujar el logotipo.');
  const scale = 192 / Math.max(image.naturalWidth, image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(image, (192 - width) / 2, (192 - height) / 2, width, height);
  return canvas.toDataURL('image/png');
}

export function menuQrSvg(url: string, pngLogo?: string) {
  const matrix = menuQrMatrix(url);
  const dimension = matrix.size + qrMargin * 2;
  const size = dimension * exportPixelsPerModule;
  const paths = [];
  for (let y = 0; y < matrix.size; y++) {
    for (let x = 0; x < matrix.size; x++) {
      if (matrix.get(y, x)) paths.push(`M${x + qrMargin} ${y + qrMargin}h1v1h-1z`);
    }
  }
  const validPng = !!pngLogo && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(pngLogo);
  const slot = validPng ? logoWindow(matrix) : null;
  let overlay = '';
  if (slot) {
    const { x, y, width } = slot;
    const left = x + qrMargin;
    const top = y + qrMargin;
    overlay = `<rect x="${left}" y="${top}" width="${width}" height="${width}" fill="#fff"/><image x="${left + 1}" y="${top + 1}" width="${width - 2}" height="${width - 2}" href="${pngLogo}"/>`;
  }
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${dimension} ${dimension}"><rect width="${dimension}" height="${dimension}" fill="#fff"/><path d="${paths.join('')}" fill="#000" shape-rendering="crispEdges"/>${overlay}</svg>`;
  return { svg: new Blob([source], { type: 'image/svg+xml' }), size, embedded: !!slot };
}

export async function renderMenuQr(url: string, publishedPng: string | null) {
  const logo = publishedPng
    ? 'data:image/png;base64,' + publishedPng
    : await logoPng('/codecanario.svg');
  const result = menuQrSvg(url, logo);
  if (publishedPng && !result.embedded)
    throw new Error('No se pudo incluir el logotipo en el código QR.');
  return { ...result, custom: publishedPng !== null };
}

export async function menuQrPng(src: string, size: number) {
  const image = await readImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo generar el PNG.');
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0);
  return canvasPng(canvas);
}
