import { HttpError } from './editor-service.ts';

const maxBytes = 192 * 1024;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];

export async function readSanityQrLogo(
  projectId: string,
  dataset: string,
  reference: string,
  request: typeof fetch = fetch,
) {
  const asset = /^image-([a-z0-9]+)-(\d+x\d+)-(jpg|jpeg|png|webp)$/.exec(reference);
  const failure = () => new HttpError(502, 'No se pudo cargar el logotipo publicado.');
  if (!asset || !/^[a-z0-9]{1,32}$/.test(projectId) || !/^[a-z0-9_-]{1,64}$/.test(dataset))
    throw failure();
  const [, id, dimensions, format] = asset;
  // Only the authorized integration and its published Sanity asset can supply this URL.
  // Fetch without an Origin or CMS credentials, since the CDN can deny browser-origin requests.
  const url = `https://cdn.sanity.io/images/${projectId}/${dataset}/${id}-${dimensions}.${format}?w=192&h=192&fit=max&fm=png`;
  const response = await request(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  }).catch(() => {
    throw failure();
  });
  if (
    !response.ok ||
    response.headers.get('content-type')?.split(';')[0] !== 'image/png' ||
    Number(response.headers.get('content-length')) > maxBytes ||
    !response.body
  )
    throw failure();
  const reader = response.body.getReader();
  const buffer = new Uint8Array(maxBytes);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > maxBytes) throw failure();
      buffer.set(value, length);
      length += value.length;
    }
  } catch {
    throw failure();
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const header = new DataView(buffer.buffer);
  const width = header.getUint32(16);
  const height = header.getUint32(20);
  if (
    length < 33 ||
    !signature.every((byte, i) => byte === buffer[i]) ||
    header.getUint32(12) !== 0x49484452 ||
    !width ||
    !height ||
    width > 192 ||
    height > 192
  )
    throw failure();
  let binary = '';
  for (let offset = 0; offset < length; offset += 8192)
    binary += String.fromCharCode(...buffer.subarray(offset, Math.min(offset + 8192, length)));
  return btoa(binary);
}
