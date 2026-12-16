import { logoLimits, permittedLogoInputs } from '../../../shared/restaurant-logo';

export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No se pudo preparar la imagen.'))),
      'image/png',
    ),
  );
}

export async function prepareLogo(file: File) {
  if (
    !permittedLogoInputs.some((mime) => mime === file.type) ||
    !file.size ||
    file.size > 4 * 1024 * 1024
  )
    throw new Error('Elige un PNG, JPEG o WebP de hasta 4 MiB.');

  const image = await createImageBitmap(file).catch(() => {
    throw new Error('El archivo no contiene una imagen que se pueda abrir.');
  });
  try {
    const { width, height } = image;
    if ([width, height].some((value) => value < logoLimits.min || value > logoLimits.inputMax))
      throw new Error('Cada lado debe tener entre 64 y 2048 píxeles.');
    const scale = Math.min(1, logoLimits.max / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(logoLimits.min, Math.round(width * scale));
    canvas.height = Math.max(logoLimits.min, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar la imagen.');
    const drawnWidth = Math.round(width * scale);
    const drawnHeight = Math.round(height * scale);
    context.drawImage(
      image,
      (canvas.width - drawnWidth) / 2,
      (canvas.height - drawnHeight) / 2,
      drawnWidth,
      drawnHeight,
    );
    return canvasPng(canvas);
  } finally {
    image.close();
  }
}

export async function logoBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
