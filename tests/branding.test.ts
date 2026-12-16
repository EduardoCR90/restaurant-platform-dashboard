// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import jsQR from 'jsqr';
import {
  logoWindow,
  menuQrMatrix,
  menuQrSvg,
  qrMargin,
} from '../src/features/content/menu-qr-render';
import { publicMenuUrl, sanityBrandingAsset } from '../src/features/content/branding-assets';
import { validateRestaurantLogo } from '../shared/restaurant-logo';
import { provisionRestaurantLogo } from '../shared/provisioning-logo';
import { readSanityQrLogo } from '../shared/sanity-qr-logo';
import { executeContent, HttpError, type ContentStore } from '../shared/editor-service';

const logo = (await readFile('tests/fixtures/restaurant-logo.png')).toString('base64');

describe('restaurant logo', () => {
  it('validates transparent PNG and rejects SVG and corrupt rasters', async () => {
    await expect(validateRestaurantLogo(logo)).resolves.toBeInstanceOf(Uint8Array);
    const corrupt = Buffer.from(logo, 'base64');
    corrupt[30] ^= 0xff;
    for (const bad of [
      Buffer.from('<svg onload="alert(1)"/>').toString('base64'),
      corrupt.toString('base64'),
    ])
      await expect(validateRestaurantLogo(bad)).rejects.toThrow();
  });

  it('assigns the asset once, requiring the exact revision of the initial settings', async () => {
    const upload = vi.fn(async () => ({
      _id: 'image-logo-160x128-png',
      url: 'https://cdn.sanity.io/result.png',
    }));
    const mutate = vi.fn(async () => ({ results: [] }));
    const query = vi
      .fn()
      .mockResolvedValueOnce({ _rev: 'first' })
      .mockResolvedValueOnce({
        _rev: 'second',
        logo: { asset: { _ref: 'image-logo-160x128-png' } },
      });
    const target: ContentStore = { query, upload, mutate };
    await provisionRestaurantLogo(target, logo, 'Restaurante de ensayo');
    await provisionRestaurantLogo(target, logo, 'Restaurante de ensayo');
    expect(upload).toHaveBeenCalledOnce();
    expect(mutate).toHaveBeenCalledWith([
      {
        patch: {
          id: 'restaurant-settings',
          ifRevisionID: 'first',
          set: {
            logo: {
              _type: 'editorialImage',
              asset: { _type: 'reference', _ref: 'image-logo-160x128-png' },
              alt: 'Restaurante de ensayo',
            },
          },
        },
      },
    ]);
  });

  it('derives only tenant-specific CDN URLs', () => {
    const asset = 'image-beef-160x128-png';
    expect(
      sanityBrandingAsset(asset, { external_project_id: 'p001', external_dataset: 'production' }),
    ).toBe(
      'https://cdn.sanity.io/images/p001/production/beef-160x128.png?w=192&h=192&fit=max&fm=png',
    );
    expect(
      sanityBrandingAsset(asset, {
        external_project_id: '../other',
        external_dataset: 'production',
      }),
    ).toBeNull();
    expect(
      sanityBrandingAsset('image-beef-160x128-svg', {
        external_project_id: 'p001',
        external_dataset: 'production',
      }),
    ).toBeNull();
  });
});

describe('menu QR', () => {
  const links = [
    'https://restaurant.example.org/carta/',
    'https://account.github.io/provisional-restaurant/carta/',
    'https://restaurante-de-temporada.example.org/restaurante-gastronomico-premium/carta/',
  ];

  it('uses the verified origin and base and rejects unsupported URLs', () => {
    expect(publicMenuUrl('https://account.github.io/provisional-restaurant/')).toBe(links[1]);
    expect(publicMenuUrl('https://restaurant.example.org')).toBe(links[0]);
    for (const url of [
      undefined,
      'http://restaurant.example.org',
      'https://x.test',
      'https://user@x.com',
      'https://x.com/#anchor',
    ])
      expect(publicMenuUrl(url)).toBeNull();
  });

  it.each(links)(
    'decodes both protected logo placement and the plain symbol for %s',
    async (url) => {
      const matrix = menuQrMatrix(url);
      const slot = logoWindow(matrix);
      expect(slot).not.toBeNull();
      const scale = 8;
      const width = (matrix.size + qrMargin * 2) * scale;
      for (const withLogo of [false, true]) {
        const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
        for (let y = 0; y < width; y++)
          for (let x = 0; x < width; x++) {
            const col = Math.floor(x / scale) - qrMargin;
            const row = Math.floor(y / scale) - qrMargin;
            if (row < 0 || col < 0 || row >= matrix.size || col >= matrix.size) continue;
            const withinLogo =
              withLogo &&
              slot &&
              col >= slot.x &&
              col < slot.x + slot.width &&
              row >= slot.y &&
              row < slot.y + slot.width;
            if (withinLogo) expect(matrix.isReserved(row, col)).toBe(0);
            const ink = withinLogo
              ? row > slot.y &&
                row < slot.y + slot.width - 1 &&
                col > slot.x &&
                col < slot.x + slot.width - 1
              : matrix.get(row, col);
            if (ink) pixels.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
          }
        expect(jsQR(pixels, width, width)?.data).toBe(url);
      }
      const svg = await menuQrSvg(url, 'data:image/png;base64,' + logo).svg.text();
      expect(svg).toContain('<image');
      expect(svg).toContain('data:image/png;base64,');
      expect(await menuQrSvg(url, 'https://external.example.org/foo.svg').svg.text()).not.toContain(
        '<image',
      );
    },
  );
});

it('only lets Super Admin upload a valid logo after tenant authorization', async () => {
  const request = {
    action: 'upload_logo',
    restaurantId: '00000000-0000-4000-8000-000000000101',
    data: logo,
  };
  const upload = vi.fn(async () => ({
    _id: 'image-logo-160x128-png',
    url: 'https://cdn.sanity.io/result.png',
  }));
  const store: ContentStore = { upload, query: vi.fn(), mutate: vi.fn() };
  const authorize = vi
    .fn()
    .mockResolvedValueOnce(store)
    .mockRejectedValueOnce(new HttpError(403, 'Fuera del restaurante'))
    .mockResolvedValue(store);
  await expect(
    executeContent(request, { authorize, canManageDesign: async () => false }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    executeContent(request, { authorize, canManageDesign: async () => true }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    executeContent(
      { ...request, data: 'PHN2Zy8+' },
      { authorize, canManageDesign: async () => true },
    ),
  ).rejects.toMatchObject({ status: 422 });
  expect(upload).not.toHaveBeenCalled();
  await expect(
    executeContent(request, { authorize, canManageDesign: async () => true }),
  ).resolves.toMatchObject({ _id: 'image-logo-160x128-png' });
  expect(upload).toHaveBeenCalledExactlyOnceWith(expect.any(Uint8Array), 'image/png');
});

it('resolves only the published logo, independently of draft state and alternative text', async () => {
  const request = { action: 'menu_qr_logo', restaurantId: '00000000-0000-4000-8000-000000000101' };
  const draft = {
    _id: 'drafts.restaurant-settings',
    _type: 'settings',
    _rev: 'draft',
    logo: { asset: { _type: 'reference', _ref: 'image-draft-64x64-png' }, alt: 'Cambios privados' },
  };
  const published = {
    _id: 'restaurant-settings',
    _type: 'settings',
    _rev: 'published',
    logo: { asset: { _type: 'reference', _ref: 'image-public-160x128-png' } },
  };
  const readQrLogo = vi.fn(async () => logo);
  const query = vi
    .fn()
    .mockResolvedValueOnce([draft, published])
    .mockResolvedValueOnce([draft, { ...published, logo: null }]);
  const store: ContentStore = { query, readQrLogo, upload: vi.fn(), mutate: vi.fn() };
  const authorize = vi
    .fn()
    .mockResolvedValueOnce(store)
    .mockResolvedValueOnce(store)
    .mockRejectedValueOnce(new HttpError(403, 'Fuera del restaurante'));

  await expect(executeContent(request, { authorize })).resolves.toEqual({ png: logo });
  await expect(executeContent(request, { authorize })).resolves.toEqual({ png: null });
  await expect(executeContent(request, { authorize })).rejects.toMatchObject({ status: 403 });
  expect(readQrLogo).toHaveBeenCalledExactlyOnceWith('image-public-160x128-png');
  expect(store.mutate).not.toHaveBeenCalled();
});

it('downloads a bounded PNG from the fixed CDN without browser Origin or credentials', async () => {
  const fetchImage = vi.fn(
    async () =>
      new Response(Uint8Array.from(Buffer.from(logo, 'base64')), {
        headers: { 'content-type': 'image/png' },
      }),
  );
  const ref = 'image-beef-160x128-png';
  await expect(readSanityQrLogo('p001', 'production', ref, fetchImage)).resolves.toBe(logo);
  expect(fetchImage).toHaveBeenCalledExactlyOnceWith(
    'https://cdn.sanity.io/images/p001/production/beef-160x128.png?w=192&h=192&fit=max&fm=png',
    { redirect: 'error', signal: expect.any(AbortSignal) },
  );
  await expect(
    readSanityQrLogo('p001', 'production', 'https://other.example/x', fetchImage),
  ).rejects.toMatchObject({ status: 502 });
  await expect(
    readSanityQrLogo(
      'p001',
      'production',
      ref,
      async () =>
        new Response(new Uint8Array(196610), { headers: { 'content-type': 'image/png' } }),
    ),
  ).rejects.toMatchObject({ status: 502 });
  expect(fetchImage).toHaveBeenCalledTimes(1);
});
