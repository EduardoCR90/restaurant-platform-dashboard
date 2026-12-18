import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import jsQR from 'jsqr';
const project = 'wanrzgumoamryuybmopa';
const userId = '00000000-0000-4000-8000-000000000001';
const restaurantId = '00000000-0000-4000-8000-000000000101';
const b = '00000000-0000-4000-8000-000000000102';
const user = {
  id: userId,
  email: 'owner@example.test',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-10-31T00:00:00Z',
};
async function mockedWorkspace(
  page: Page,
  superAdmin = false,
  contentModule = true,
  blog = false,
  historical = false,
) {
  const accessToken =
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url') +
    '.' +
    Buffer.from(
      JSON.stringify({
        sub: userId,
        role: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url') +
    '.test-signature';
  await page.addInitScript(
    ({ project, accessToken, user }) => {
      localStorage.setItem(
        `sb-${project}-auth-token`,
        JSON.stringify({
          access_token: accessToken,
          refresh_token: 'isolated-test-refresh-token',
          token_type: 'bearer',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          expires_in: 3600,
          user,
        }),
      );
    },
    { project, accessToken, user },
  );
  let snapshot = {
    id: blog ? 'post-1' : 'page1',
    visualContractVersion: 2 as const,
    permissions: {
      contractVersion: 1 as const,
      manageDesign: superAdmin,
      designDraft: false,
      editPageBlocks: true as const,
    },
    kind: blog ? 'post' : 'page',
    draftRev: null as string | null,
    publishedRev: 'published-1' as string | null,
    document: {
      title: 'Experiencias',
      slug: { _type: 'slug', current: historical ? 'inicio' : 'experiencias' },
      ...(historical ? { composition: { hero: { caption: 'Texto original de ensayo' } } } : {}),
      intro: 'Contenido de ensayo',
      blocks: [],
      ...(blog
        ? {
            excerpt: 'Un extracto de muestra',
            publishedAt: '2026-12-04',
            body: [
              {
                _type: 'block',
                _key: 'demo',
                style: 'normal',
                markDefs: [],
                children: [{ _type: 'span', _key: 'text', text: 'Texto de ensayo', marks: [] }],
              },
            ],
            image: {
              _type: 'editorialImage',
              alt: 'Mesa preparada',
              asset: {
                _type: 'reference',
                _ref: 'image-fe596b619aa48c3e58ca50047faf01bc9fea5d0a-680x453-webp',
              },
            },
          }
        : {}),
      seo: { title: 'Experiencias', description: 'Descripción de ensayo' },
    },
  };
  let publishedDocument = structuredClone(snapshot.document);
  let removed = false;
  await page.route(`https://${project}.supabase.co/**`, async (route) => {
    const url = new URL(route.request().url());
    let body: unknown = {};
    if (url.pathname.endsWith('/auth/v1/user')) body = user;
    else if (url.pathname.includes('/rest/v1/profiles'))
      body = { id: userId, display_name: 'Equipo de prueba', status: 'active' };
    else if (url.pathname.includes('/rest/v1/restaurants'))
      body = [
        { id: restaurantId, name: 'Restaurante de prueba', slug: 'test', status: 'active' },
        { id: b, name: 'Segundo restaurante', slug: 'second', status: 'active' },
      ];
    else if (url.pathname.includes('/rest/v1/restaurant_memberships'))
      body = [
        {
          restaurant_id: restaurantId,
          user_id: userId,
          role: 'restaurant_owner',
          status: 'active',
        },
        { restaurant_id: b, user_id: userId, role: 'restaurant_staff', status: 'active' },
      ];
    else if (url.pathname.includes('/rest/v1/restaurant_module_entitlements'))
      body = [
        { restaurant_id: restaurantId, module_key: 'content_management', granted: contentModule },
        ...(blog ? [{ restaurant_id: restaurantId, module_key: 'blog', granted: true }] : []),
      ];
    else if (url.pathname.includes('/rest/v1/restaurant_modules'))
      body = [
        { restaurant_id: restaurantId, module_key: 'content_management', enabled: contentModule },
        ...(blog ? [{ restaurant_id: restaurantId, module_key: 'blog', enabled: true }] : []),
      ];
    else if (url.pathname.includes('/rest/v1/restaurant_integrations')) body = [];
    else if (url.pathname.includes('/rpc/is_platform_admin')) body = superAdmin;
    else if (url.pathname.includes('/rpc/restaurant_web_summary'))
      body =
        route.request().postDataJSON().target === restaurantId
          ? { url: 'https://restaurant.example.test/', confirmedAt: '2026-12-10T10:00:00Z' }
          : null;
    else if (url.pathname.includes('/functions/v1/publications')) body = [];
    else if (url.pathname.includes('/functions/v1/content')) {
      const request = route.request().postDataJSON() as {
        action: string;
        kind: string;
        document?: typeof snapshot.document;
        draftRev?: string | null;
        publishedRev?: string | null;
      };
      if (request.action === 'list')
        body =
          request.kind === snapshot.kind && !removed
            ? [
                {
                  id: snapshot.id,
                  title: snapshot.document.title,
                  draft: !!snapshot.draftRev,
                  published: !!snapshot.publishedRev,
                  withdrawn: (snapshot as { withdrawn?: boolean }).withdrawn || false,
                },
              ]
            : [];
      if (request.action === 'get') body = snapshot;
      if (request.action === 'save') {
        expect(request.publishedRev).toBe(snapshot.publishedRev);
        snapshot = { ...snapshot, draftRev: 'draft-1', document: request.document! };
        body = snapshot;
      }
      if (request.action === 'publish') {
        expect(request.draftRev).toBe(snapshot.draftRev);
        snapshot = { ...snapshot, draftRev: null, publishedRev: 'published-2' };
        publishedDocument = structuredClone(snapshot.document);
        body = snapshot;
      }
      if (request.action === 'withdraw') {
        snapshot = {
          ...snapshot,
          draftRev: null,
          publishedRev: 'withdrawn-rev',
          document: { ...snapshot.document, status: 'hidden' },
          withdrawn: true,
        } as typeof snapshot;
        publishedDocument = structuredClone(snapshot.document);
        body = snapshot;
      }
      if (request.action === 'restore') {
        snapshot = {
          ...snapshot,
          draftRev: null,
          publishedRev: 'restored-rev',
          document: { ...snapshot.document, status: 'published' },
          withdrawn: false,
        } as typeof snapshot;
        publishedDocument = structuredClone(snapshot.document);
        body = snapshot;
      }
      if (request.action === 'create') {
        snapshot = {
          id: 'new-generated',
          visualContractVersion: 2,
          permissions: {
            contractVersion: 1,
            manageDesign: superAdmin,
            designDraft: false,
            editPageBlocks: true,
          },
          kind: blog ? 'post' : 'page',
          draftRev: 'new-draft',
          publishedRev: null,
          document: request.document!,
        };
        removed = false;
        body = snapshot;
      }
      if (request.action === 'discard') {
        const existing = !!snapshot.publishedRev;
        snapshot = { ...snapshot, draftRev: null, document: publishedDocument };
        removed = !existing;
        body = {
          discarded: true,
          id: snapshot.id,
          kind: 'page',
          snapshot: existing ? snapshot : null,
        };
      }
    }
    await route.fulfill({ json: body });
  });
  return { published: () => publishedDocument };
}
async function resolveConfirmation(page: Page, accepted: boolean) {
  const modal = page.locator('.editorial-confirm');
  await modal.getByRole('button', { name: 'Cancelar', exact: true }).waitFor();
  await modal.locator(accepted ? 'button.primary' : 'button:not(.primary)').click();
}

test('rutas privadas y recuperación en móvil, sin llamadas de escritura remotas', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/content/page');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Bienvenido de nuevo' })).toBeVisible();
  await page.screenshot({ path: 'test-results/login-mobile.png', fullPage: true });
  await page.getByRole('link', { name: '¿Has olvidado tu contraseña?' }).click();
  await expect(page.getByRole('heading', { name: 'Volver a entrar' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('un enlace de recuperación abre el formulario y cambia la contraseña sin sesión previa', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let updatedPassword = '';
  await page.route(`https://${project}.supabase.co/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/auth/v1/user')) {
      if (request.method() === 'PUT') {
        const payload = request.postDataJSON() as { password?: string };
        updatedPassword = payload.password || '';
      }
      await route.fulfill({ json: user });
      return;
    }
    if (url.pathname.includes('/rest/v1/profiles')) {
      await route.fulfill({
        json: { id: userId, display_name: 'Equipo de prueba', status: 'active' },
      });
      return;
    }
    await route.fulfill({ json: {} });
  });
  const accessToken =
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url') +
    '.' +
    Buffer.from(
      JSON.stringify({
        sub: userId,
        role: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url') +
    '.recovery-signature';
  await page.goto(
    `/auth/update-password#access_token=${accessToken}&refresh_token=recovery-refresh&type=recovery&expires_in=3600&token_type=bearer`,
  );
  await expect(page.getByRole('heading', { name: 'Configura tu acceso' })).toBeVisible();
  await expect(page).toHaveURL('/auth/update-password');
  await page.getByLabel('Contraseña', { exact: true }).fill('recovery-password-2026');
  await page.getByLabel('Repite la contraseña', { exact: true }).fill('recovery-password-2026');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Contraseña actualizada. Ya puedes entrar en tu espacio.',
  );
  expect(updatedPassword).toBe('recovery-password-2026');
  expect(errors).toEqual([]);
});
test('selección autorizada, edición, guardado y publicación (API de ensayo)', async ({ page }) => {
  await mockedWorkspace(page);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Restaurante de prueba', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/dashboard-desktop.png', fullPage: true });
  await page.goto('/content/page');
  await page.getByRole('link', { name: /^Experiencias Publicado/ }).click();
  await page.getByRole('textbox', { name: /^Título\s*\*$/ }).fill('Nueva experiencia');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Borrador guardado. Estos cambios todavía no son públicos.',
  );
  await page.getByRole('button', { name: 'Publicar cambios ↗' }).click();
  await resolveConfirmation(page, true);
  await expect(page.getByRole('status')).toContainText('Publicación guardada');
  await page.getByLabel('Restaurante', { exact: true }).selectOption(b);
  await expect(
    page.getByRole('heading', { name: 'Segundo restaurante', exact: true }),
  ).toBeVisible();
  await page.goto('/content/page');
  await expect(
    page.getByRole('heading', { name: 'Este espacio no está disponible.' }),
  ).toBeVisible();
});

test('editor descarta borrador, retira y recupera sin borrar contenido publicado', async ({
  page,
}) => {
  await mockedWorkspace(page);
  await page.goto('/content/page/page1');
  const title = page.getByRole('textbox', { name: /^Título\s*\*$/ });
  await title.fill('Texto provisional');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.locator('.badge')).toHaveText('Cambios pendientes de publicar');
  await page.getByRole('button', { name: 'Descartar cambios' }).click();
  await resolveConfirmation(page, true);
  await expect(title).toHaveValue('Experiencias');
  await expect(page.locator('.badge')).toHaveText('Publicado');
  await page.getByRole('button', { name: 'Retirar de publicación' }).click();
  await resolveConfirmation(page, true);
  await expect(page.locator('.badge')).toHaveText('Retirado de publicación');
  await page.reload();
  await expect(page.locator('.badge')).toHaveText('Retirado de publicación');
  await page.getByRole('button', { name: 'Volver a publicar' }).click();
  await resolveConfirmation(page, true);
  await expect(page.locator('.badge')).toHaveText('Publicado');
  await expect(title).toHaveValue('Experiencias');
});

test('documento nunca publicado permite descartar únicamente su borrador', async ({ page }) => {
  await mockedWorkspace(page);
  await page.goto('/content/page/new');
  await page.getByRole('textbox', { name: /^Título\s*\*$/ }).fill('Página nueva de ensayo');
  await page.getByText('URL, buscadores y navegación', { exact: true }).click();
  await page.getByRole('textbox', { name: /Identificador de la URL/ }).fill('nueva-pagina');
  await page.getByRole('textbox', { name: 'Título SEO *', exact: true }).fill('Página nueva');
  await page
    .getByRole('textbox', { name: /Descripción \(máximo/ })
    .fill('Descripción de la página nueva');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page).toHaveURL(/new-generated$/);
  await expect(page.locator('.badge')).toHaveText('Borrador');
  await page.getByRole('button', { name: 'Descartar cambios' }).click();
  await resolveConfirmation(page, true);
  await expect(page).toHaveURL(/\/content\/page$/);
  await expect(page.getByText('Aún no hay páginas.', { exact: true })).toBeVisible();
});

test('avisa al navegar y cambiar restaurante; cancelar conserva campos, guardar elimina avisos', async ({
  page,
}) => {
  await mockedWorkspace(page);
  await page.goto('/content/page/page1');
  const title = page.getByRole('textbox', { name: /^Título\s*\*$/ });
  await title.fill('Cambios locales protegidos');
  await page.getByRole('link', { name: 'Vista general', exact: true }).first().click();
  await resolveConfirmation(page, false);
  await expect(page).toHaveURL(/page1$/);
  await expect(title).toHaveValue('Cambios locales protegidos');
  await page.getByLabel('Restaurante', { exact: true }).selectOption(b);
  await resolveConfirmation(page, false);
  await expect(page.getByLabel('Restaurante', { exact: true })).toHaveValue(restaurantId);
  await expect(title).toHaveValue('Cambios locales protegidos');
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('status')).toContainText('Borrador guardado');
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(false);
  await page.getByLabel('Restaurante', { exact: true }).selectOption(b);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.editorial-confirm')).toBeHidden();
  await page.goto('/content/page');
  await expect(
    page.getByRole('heading', { name: 'Este espacio no está disponible.' }),
  ).toBeVisible();
});

test('preset personalizado se guarda como borrador y se publica sin cambiar permisos (API de ensayo)', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  let saved = false,
    published = false;
  let snapshot = {
    id: 'restaurant-settings',
    kind: 'settings',
    visualContractVersion: 2,
    permissions: { contractVersion: 1, manageDesign: true, designDraft: false },
    draftRev: null as string | null,
    publishedRev: 'settings-pub',
    document: {
      name: 'Restaurante de prueba',
      tagline: 'Firma',
      concept: 'Concepto',
      address: 'Dirección de prueba',
      email: 'contact@example.test',
      phone: '000',
      isFictional: true,
      hours: [{ _key: 'h', days: 'Lunes', time: '12:00' }],
    },
  };
  await page.route(`https://${project}.supabase.co/functions/v1/content`, async (route) => {
    const request = route.request().postDataJSON();
    if (request.kind !== 'settings') {
      await route.fallback();
      return;
    }
    if (request.action === 'save') {
      expect(request.visualContractVersion).toBe(2);
      expect(request.document.theme).toEqual({ preset: 'modern' });
      snapshot = { ...snapshot, draftRev: 'settings-draft', document: request.document };
      saved = true;
    }
    if (request.action === 'publish') {
      expect(request.draftRev).toBe('settings-draft');
      snapshot = { ...snapshot, draftRev: null, publishedRev: 'settings-pub2' };
      published = true;
    }
    await route.fulfill({ json: snapshot });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/content/settings/restaurant-settings');
  await page.getByText('Identidad visual y opciones avanzadas', { exact: true }).click();
  await page.getByLabel('Diseño base').selectOption('modern');
  await expect(page.getByLabel('Vista previa orientativa del tema')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  expect(saved).toBe(true);
  await page.getByRole('button', { name: 'Publicar cambios ↗' }).click();
  await resolveConfirmation(page, true);
  await expect(
    page.getByText(
      'Publicación guardada. Puedes seguir la actualización de la web en esta página.',
    ),
  ).toBeVisible();
  expect(published).toBe(true);
  await page.screenshot({ path: 'test-results/theme-modern-mobile.png', fullPage: true });
});

test('composición permite reordenar y ocultar sin borrar los bloques (API de ensayo)', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  await page.goto('/content/page/page1');
  await page.getByText('Bloques y composición de la página', { exact: true }).click();
  await page.getByText('Biblioteca de componentes', { exact: true }).click();
  await page.getByRole('searchbox', { name: 'Buscar componentes' }).fill('Separador');
  await page.getByRole('button', { name: 'Añadir Separador', exact: true }).click();
  await page.getByRole('button', { name: 'Añadir Separador', exact: true }).click();
  await page.getByRole('button', { name: 'Ocultar bloque 1', exact: true }).click();
  await page.getByRole('button', { name: 'Bajar bloque 1', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mostrar bloque 2', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  await page.reload();
  await page.getByText('Bloques y composición de la página', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mostrar bloque 2', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quitar bloque 1', exact: true }).click();
  await resolveConfirmation(page, false);
  await expect(page.locator('.block-panel')).toHaveCount(2);
  await page.getByRole('button', { name: 'Quitar bloque 1', exact: true }).click();
  await resolveConfirmation(page, true);
  await expect(page.locator('.block-panel')).toHaveCount(1);
});

test('client Admin has editorial controls but cannot change design, modules or template', async ({
  page,
}) => {
  await mockedWorkspace(page);
  const settings = {
    name: 'Restaurante de prueba',
    tagline: 'Firma',
    concept: 'Concepto',
    address: 'Dirección de prueba',
    email: 'contact@example.test',
    phone: '000',
    isFictional: true,
    hours: [{ _key: 'h', days: 'Lunes', time: '12:00' }],
    theme: { preset: 'modern' },
  };
  let snapshot = {
    id: 'restaurant-settings',
    kind: 'settings',
    visualContractVersion: 2,
    permissions: { contractVersion: 1, manageDesign: false, designDraft: false },
    draftRev: null as string | null,
    publishedRev: 'pub',
    document: settings,
  };
  await page.route(`https://${project}.supabase.co/functions/v1/content`, async (route) => {
    const request = route.request().postDataJSON();
    if (request.kind !== 'settings') {
      await route.fallback();
      return;
    }
    if (request.action === 'save') {
      expect(request.document.theme).toEqual({ preset: 'modern' });
      snapshot = { ...snapshot, draftRev: 'draft', document: request.document };
    }
    await route.fulfill({ json: snapshot });
  });
  await page.goto('/content/settings/restaurant-settings');
  await expect(page.getByLabel(/^Concepto/)).toBeVisible();
  await expect(page.getByLabel('Diseño base')).toHaveCount(0);
  await expect(page.getByText('Logo', { exact: true })).toHaveCount(0);
  await page.getByLabel(/^Concepto/).fill('Texto editado por el cliente');
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  await page.goto('/modules');
  await expect(page.getByRole('button', { name: /^(Activar|Desactivar)$/ })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/content\/settings\/restaurant-settings$/);
  await expect(page.getByText('Template y versión de la web')).toHaveCount(0);
  await page.goto('/administration/settings');
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
  await page.goto('/administration/modules');
  await expect(page.getByRole('alert')).toHaveText('No tienes acceso a esta sección');
  await page.goto('/administration');
  await expect(page.getByRole('alert')).toHaveText('No tienes acceso a esta sección');
  await expect(page.getByRole('heading', { name: 'Crear un restaurante' })).toHaveCount(0);
});

test('Super Admin prepara el alta integral sin credenciales ni IDs externos en el navegador', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  const release = {
    template_key: 'restaurant-editorial',
    version: '0.12.0',
    source_commit: 'a'.repeat(40),
    distribution_hash: 'b'.repeat(64),
    configuration_contract: 1,
    content_contract: 'salitre-v1',
    visual_contract: 2,
  };
  await page.route(`https://${project}.supabase.co/rest/v1/template_releases*`, (route) =>
    route.fulfill({ json: [{ ...release, version: '0.10.9' }, release] }),
  );
  let startedRequestId = '';
  let releaseApexPreflight: () => void = () => {};
  const apexPreflight = new Promise<void>((resolve) => {
    releaseApexPreflight = resolve;
  });
  let submissions = 0;
  let startedModules: unknown[] = [];
  let resumed = false;
  let domainVerified = false;
  const aggregate = (state: 'awaiting' | 'succeeded') => ({
    request_id: startedRequestId,
    name: 'Burger House',
    slug: 'burger-house',
    client_email: 'burger@example.com',
    client_role: 'restaurant_owner',
    template: { template_key: 'restaurant-editorial', version: '0.12.0' },
    visual: { preset: 'lagar', colors: { accent: '#664433' } },
    modules: startedModules,
    domain: { hostname: 'www.burger-house.example', mode: 'subdomain' },
    sanity_request_id: '00000000-0000-4000-8000-000000000402',
    astro_request_id: '00000000-0000-4000-8000-000000000403',
    restaurant_id: state === 'succeeded' ? restaurantId : null,
    integration_id: state === 'succeeded' ? '00000000-0000-4000-8000-000000000404' : null,
    invitation_id: state === 'succeeded' ? '00000000-0000-4000-8000-000000000405' : null,
    client_user_id: state === 'succeeded' ? '00000000-0000-4000-8000-000000000406' : null,
    repository: state === 'succeeded' ? 'EduardoCR90/burger-house-restaurant' : null,
    site_url:
      state === 'succeeded'
        ? domainVerified
          ? 'https://www.burger-house.example/'
          : 'https://eduardocr90.github.io/burger-house-restaurant/'
        : null,
    status: state,
    stage: state === 'succeeded' ? 'completed' : 'sanity',
    attempt_count: state === 'succeeded' ? 2 : 1,
    retryable: false,
    error_code: null,
    sanity:
      state === 'awaiting'
        ? {
            request_id: '00000000-0000-4000-8000-000000000402',
            restaurant_id: '00000000-0000-4000-8000-000000000407',
            integration_id: '00000000-0000-4000-8000-000000000404',
            name: 'Burger House',
            slug: 'burger-house',
            project_key: 'r1234567890abcde',
            project_id: 'lvtvr3ef',
            manage_url: 'https://www.sanity.io/manage/project/lvtvr3ef',
            dataset: 'production',
            status: 'awaiting',
            stage: 'awaiting_sanity_admin',
            attempt_count: 1,
            retryable: false,
            error_code: null,
            created_at: '2026-11-01T00:00:00Z',
            updated_at: '2026-11-01T00:00:01Z',
          }
        : null,
    astro: null,
    dns:
      state === 'succeeded'
        ? {
            hostname: 'www.burger-house.example',
            mode: 'subdomain',
            target: 'eduardocr90.github.io',
            status: domainVerified ? 'verified' : 'dns_pending',
            records: [
              {
                type: 'CNAME',
                name: 'www.burger-house.example',
                value: 'eduardocr90.github.io',
              },
            ],
          }
        : null,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:01Z',
  });
  await page.route(
    `https://${project}.supabase.co/functions/v1/restaurant-provisioning`,
    async (route) => {
      const request = route.request().postDataJSON();
      if (request.operation === 'list') {
        await route.fulfill({
          json: startedRequestId ? [aggregate(resumed ? 'succeeded' : 'awaiting')] : [],
        });
        return;
      }
      if (request.operation === 'preflight') {
        const { hostname, mode } = request.payload;
        const apex = ['example.com', 'example.co.uk'].includes(hostname);
        if (hostname) expect(mode).toBe(apex ? 'apex' : 'subdomain');
        if (hostname === 'example.com') await apexPreflight;
        await route.fulfill({
          json: {
            slugTaken: false,
            domainTaken: false,
            semanticPalette: true,
            records: hostname
              ? apex
                ? [
                    { type: 'A', name: hostname, value: '185.199.108.153' },
                    { type: 'AAAA', name: hostname, value: '2606:50c0:8000::153' },
                  ]
                : [{ type: 'CNAME', name: hostname, value: 'eduardocr90.github.io' }]
              : undefined,
          },
        });
        return;
      }
      if (request.operation === 'domain_check') {
        await route.fulfill({
          json: { phase: domainVerified ? 'verified' : 'configuration', https: domainVerified },
        });
        return;
      }
      if (request.operation === 'progress') {
        expect(request.payload.request_id).toBe(startedRequestId);
        await route.fulfill({
          json: {
            job: aggregate(resumed ? 'succeeded' : 'awaiting'),
            events: [
              domainVerified
                ? {
                    source: 'domain',
                    stage: 'domain_verified',
                    status: 'succeeded',
                    attempt: 1,
                    error_code: null,
                    occurred_at: '2026-11-01T00:01:02Z',
                  }
                : {
                    source: 'sanity',
                    stage: 'awaiting_sanity_admin',
                    status: 'awaiting',
                    attempt: 1,
                    error_code: null,
                    occurred_at: '2026-11-01T00:00:02Z',
                  },
            ],
          },
        });
        return;
      }
      if (request.operation === 'verify_sanity_admin') {
        resumed = true;
        expect(request).toEqual({
          operation: 'verify_sanity_admin',
          payload: { request_id: startedRequestId },
        });
        await route.fulfill({ json: aggregate('succeeded') });
        return;
      }
      expect(request).toMatchObject({
        operation: 'start',
        payload: {
          name: 'Burger House',
          slug: 'burger-house',
          client_email: 'burger@example.com',
          client_role: 'restaurant_owner',
          visual: { preset: 'lagar', colors: { accent: '#664433' } },
          domain: { hostname: 'www.burger-house.example', mode: 'subdomain' },
        },
      });
      expect(request.payload.request_id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(JSON.stringify(request)).not.toMatch(/token|project_id|repository|organization/i);
      if (++submissions > 1) expect(request.payload.request_id).toBe(startedRequestId);
      startedRequestId = request.payload.request_id;
      startedModules = request.payload.modules;
      expect(request.payload.template).toBeUndefined();
      expect(startedModules).toEqual([
        { key: 'content_management', granted: true, enabled: true },
        { key: 'blog', granted: true, enabled: true },
      ]);
      await route.fulfill(
        submissions === 1
          ? { status: 503, json: { error: 'No se pudo confirmar la solicitud.' } }
          : { json: aggregate('awaiting') },
      );
    },
  );
  await page.clock.install();
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto('/administration');
  await page.getByText('Altas de restaurantes', { exact: true }).click();
  await page.getByRole('link', { name: 'Crear un restaurante' }).click();
  const provisioning = page.getByRole('region', { name: 'Crear un restaurante' });
  await provisioning.getByLabel('Nombre del restaurante').fill('Burger House');
  await provisioning.getByLabel('Email del propietario').fill('burger@example.com');
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await expect(provisioning.getByRole('heading', { name: 'Identidad' })).toBeFocused();
  await provisioning.getByRole('button', { name: 'Anterior' }).click();
  await expect(provisioning.getByLabel('Nombre del restaurante')).toHaveValue('Burger House');
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await expect(provisioning.getByText('Sube el logotipo del restaurante.')).toBeVisible();
  const logoInput = provisioning.getByLabel('Logotipo del restaurante (obligatorio)');
  await logoInput.setInputFiles({
    name: 'renamed.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
  });
  await expect(
    provisioning.getByText('El contenido del archivo no coincide con su formato.'),
  ).toBeVisible();
  await logoInput.setInputFiles('tests/fixtures/restaurant-logo.png');
  await expect(
    provisioning.getByRole('img', { name: 'Vista previa del logotipo' }),
  ).toHaveAttribute('src', /^blob:/);
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await expect(provisioning.getByRole('heading', { name: 'Diseño', exact: true })).toBeFocused();
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await expect(provisioning.getByText('Elige un diseño', { exact: false })).toBeVisible();
  const designs = provisioning.getByLabel('Dirección visual');
  await expect(designs.locator('option')).toHaveCount(9);
  await expect(designs.locator('optgroup')).toHaveCount(4);
  await designs.selectOption('lagar');
  await expect(provisioning.getByText('Elige el diseño que quieres usar.')).toBeVisible();
  await provisioning.getByRole('button', { name: 'Carta', exact: true }).click();
  const preview = provisioning.getByRole('img', { name: 'Carta con el diseño Lagar' });
  await expect(preview).toBeVisible();
  await expect
    .poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await provisioning.getByRole('button', { name: 'Usar este diseño' }).click();
  await expect(provisioning.getByText('Diseño seleccionado · Lagar')).toBeVisible();
  await expect(provisioning.getByLabel('Template versionado')).toHaveCount(0);
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await provisioning.getByText('Colores avanzados', { exact: true }).click();
  await provisioning.getByLabel('Valor de color: Acento', { exact: true }).fill('#664433');
  await expect(
    provisioning.getByLabel('Valor de color: Fondo general', { exact: true }),
  ).toHaveAttribute('placeholder', '#fbf1db');
  const palette = provisioning.locator('.palette-editor');
  const paper = palette.getByLabel('Valor de color: Fondo general', { exact: true });
  const text = palette.getByLabel('Valor de color: Texto principal', { exact: true });
  await paper.fill('#ffffff');
  await text.fill('#aaaaaa');
  await palette.getByText(/^Contraste ·/).click();
  await palette.getByRole('button', { name: 'Aplicar sugerencias' }).click();
  await expect(
    page.getByRole('dialog', { name: '¿Aplicar sugerencias de contraste?' }),
  ).toBeVisible();
  await resolveConfirmation(page, true);
  await expect(palette.getByRole('button', { name: 'Deshacer sugerencias' })).toBeVisible();
  await palette.getByRole('button', { name: 'Deshacer sugerencias' }).click();
  await expect(text).toHaveValue('#aaaaaa');
  await paper.fill('');
  await text.fill('');
  await page.screenshot({ path: 'test-results/paleta-alta.png', fullPage: true });
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await provisioning.getByRole('checkbox', { name: 'Activar Blog' }).check();
  await expect(provisioning.getByRole('checkbox')).toHaveCount(1);
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await expect(provisioning.getByLabel('Dirección de la web')).toHaveValue(
    'burger-house.codecanario.com',
  );
  await provisioning.getByLabel('Dirección de la web').fill('gastro.codecanario.com');
  await provisioning.getByRole('button', { name: 'Continuar' }).click();
  await expect(
    provisioning.getByText('Las direcciones reservadas', { exact: false }),
  ).toBeVisible();
  const address = provisioning.getByLabel('Dirección de la web');
  const records = provisioning.getByRole('list', { name: 'Registros DNS' });
  for (const [host, apex] of [
    [' Example.COM. ', true],
    ['example.co.uk', true],
    ['www.example.com', false],
    ['menu.example.com', false],
    ['burger-house.codecanario.com', false],
    ['www.burger-house.example', false],
  ] as const) {
    await address.fill(host);
    const typeLabel = apex ? 'Dominio raíz · registros A y AAAA' : 'Subdominio · registro CNAME';
    await expect(provisioning.getByText(typeLabel, { exact: true })).toBeVisible();
    await expect(provisioning.getByLabel('¿Dónde se abrirá la web?')).toHaveCount(0);
    await provisioning.getByRole('button', { name: 'Continuar' }).click();
    if (host === ' Example.COM. ') {
      await expect(address).toBeDisabled();
      await expect(
        provisioning.getByRole('button', { name: 'Usar dirección sugerida' }),
      ).toBeDisabled();
      releaseApexPreflight();
    }
    await expect(provisioning.getByRole('heading', { name: 'Confirmación' })).toBeFocused();
    await expect(provisioning.getByText(typeLabel, { exact: true })).toBeVisible();
    await provisioning.getByText('Registros DNS de GitHub Pages', { exact: true }).click();
    if (apex) {
      await expect(records).toContainText('185.199.108.153');
      await expect(records).toContainText('2606:50c0:8000::153');
      await expect(records).not.toContainText('CNAME');
    } else {
      await expect(records).toContainText('CNAME');
      await expect(records).toContainText('eduardocr90.github.io');
      await expect(records).not.toContainText('185.199.108.153');
    }
    if (host !== 'www.burger-house.example') {
      await provisioning.getByRole('button', { name: 'Anterior' }).click();
      await expect(address).toHaveValue(host);
    }
  }
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `width ${width}`,
    ).toBe(true);
  }
  await provisioning.getByRole('button', { name: 'Crear restaurante' }).click();
  await provisioning.getByRole('button', { name: 'Reintentar la misma solicitud' }).click();
  await expect(page.getByText('Acción manual pendiente')).toBeVisible();
  await expect(page.getByText('lvtvr3ef')).toBeVisible();
  await expect(page.getByText('Falta asignar el administrador en Sanity')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir proyecto en Sanity Manage' })).toHaveAttribute(
    'href',
    'https://www.sanity.io/manage/project/lvtvr3ef',
  );
  await page.getByRole('button', { name: 'Verificar y continuar' }).click();
  await expect(page.getByText(/Alta completada · intento 2/)).toBeVisible();
  await page.getByText('Detalles técnicos', { exact: true }).click();
  await expect(
    page.getByText('EduardoCR90/burger-house-restaurant', { exact: false }).first(),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: 'eduardocr90.github.io' })).toBeVisible();
  await page
    .getByRole('heading', { name: 'Conectar el dominio personalizado' })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/alta-dominio-pendiente.png' });
  domainVerified = true;
  await page.clock.fastForward(8_100);
  await expect(page.getByText('Dominio personalizado confirmado', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir web pública' })).toHaveAttribute(
    'href',
    'https://www.burger-house.example/',
  );
  await expect(
    page.getByRole('heading', { name: 'Conectar el dominio personalizado' }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Dominio personalizado confirmado', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir a la gestión editorial' })).toBeVisible();
  await page.getByRole('link', { name: 'Abrir web pública' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/alta-verificada.png' });
});

test('el propietario navega con teclado y abre la configuración editorial a 320 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await mockedWorkspace(page);
  await page.route(`https://${project}.supabase.co/functions/v1/content`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const request = route.request().postDataJSON();
    if (request.action !== 'get' || request.kind !== 'settings') return route.fallback();
    expect(request).toMatchObject({
      action: 'get',
      kind: 'settings',
      id: 'restaurant-settings',
      restaurantId,
    });
    await route.fulfill({
      json: {
        id: 'restaurant-settings',
        kind: 'settings',
        visualContractVersion: 2,
        draftRev: null,
        publishedRev: null,
        document: {},
      },
    });
  });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Menú', exact: true });
  await menu.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Menú del restaurante' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Contenido' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(menu).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.keyboard.press('Enter');
  await dialog.getByRole('link', { name: 'Configuración', exact: true }).click();
  await expect(page).toHaveURL(/\/content\/settings\/restaurant-settings$/);
  await expect(page.getByText('Nuevo · sin guardar')).toBeVisible();
});

test('un cliente crea, edita y publica la primera historia desde un dataset vacío simulado', async ({
  page,
}) => {
  await mockedWorkspace(page);
  const id = 'restaurant-story';
  let draftRev: string | null = null;
  let publishedRev: string | null = null;
  let document: Record<string, unknown> = {};
  const actions: string[] = [];
  const menuRequests: string[] = [];
  await page.route(`https://${project}.supabase.co/functions/v1/content`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const req = route.request().postDataJSON();
    if (req.action === 'list' && ['category', 'dish'].includes(req.kind)) {
      menuRequests.push(req.kind);
      return route.fulfill({ status: 503, json: { error: 'Carta no disponible en el fixture' } });
    }
    if (req.kind !== 'story') return route.fallback();
    expect(req.restaurantId).toBe(restaurantId);
    expect(req.id).toBe(id);
    actions.push(req.action);
    if (req.action === 'save') {
      expect(req.draftRev).toBe(draftRev);
      expect(req.publishedRev).toBe(publishedRev);
      draftRev = draftRev ? 'draft-2' : 'draft-1';
      document = req.document;
    }
    if (req.action === 'publish') {
      expect(req.draftRev).toBe('draft-2');
      expect(document.body).toBe('Texto editado');
      draftRev = null;
      publishedRev = 'published-1';
    }
    await route.fulfill({ json: { id, kind: 'story', document, draftRev, publishedRev } });
  });

  await page.goto('/content/story/restaurant-story');
  await expect(page.getByText('Nuevo · sin guardar')).toBeVisible();
  await page.getByRole('textbox', { name: 'Título *', exact: true }).fill('Nuestra historia');
  await page.getByRole('textbox', { name: 'Historia *', exact: true }).fill('Texto inicial');
  await page.getByRole('textbox', { name: 'Filosofía *', exact: true }).fill('Cocina local');
  await page.getByText('Equipo y chef', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Chef *', exact: true }).fill('Chef de prueba');
  await page.getByRole('textbox', { name: 'Biografía *', exact: true }).fill('Biografía de prueba');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  await page.getByRole('textbox', { name: 'Historia *', exact: true }).fill('Texto editado');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('button', { name: 'Publicar cambios' })).toBeEnabled();
  await page.getByRole('button', { name: 'Publicar cambios' }).click();
  await resolveConfirmation(page, true);
  await expect(page.getByText('Publicación guardada.', { exact: false })).toBeVisible();
  expect(menuRequests).toEqual([]);
  expect(actions[0]).toBe('get');
  expect(actions.filter((action) => action !== 'get')).toEqual(['save', 'save', 'publish']);
});

test('Super Admin revisa el alcance y confirma el identificador antes de suspender el fixture', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  const plan = {
    restaurant_id: restaurantId,
    slug: 'test',
    name: 'Restaurante de prueba',
    blocked: null,
    project_id: 'pfixture',
    dataset: 'production',
    repository: 'owner/test-restaurant',
    repository_id: '123456',
    domain: null,
    memberships: 1,
    invitations: 0,
  };
  const digest = 'a'.repeat(64);
  const operations: string[] = [];
  await page.route(`https://${project}.supabase.co/functions/v1/platform-admin`, async (route) => {
    const input = route.request().postDataJSON();
    operations.push(input.operation);
    if (input.operation === 'removal_list') return route.fulfill({ json: [] });
    if (input.operation === 'removal_preview') {
      expect(input.payload).toEqual({ restaurant_id: restaurantId });
      return route.fulfill({ json: { plan, digest } });
    }
    expect(input).toEqual({
      operation: 'removal_start',
      payload: {
        restaurant_id: restaurantId,
        confirmation: 'test',
        digest,
      },
    });
    return route.fulfill({
      json: {
        job: {
          plan,
          stage: 'github',
          attempts: 0,
          available_at: new Date(Date.now() + 60_000).toISOString(),
          updated_at: '2026-12-01T21:53:00Z',
          busy: false,
          error_code: null,
        },
      },
    });
  });
  await page.goto('/administration');
  await page.getByLabel('Restaurante', { exact: true }).selectOption(restaurantId);
  await page.getByText('Eliminar restaurante', { exact: true }).click();
  const panel = page.getByRole('region', { name: 'Eliminar un restaurante' });
  await panel.getByRole('button', { name: 'Revisar recursos' }).click();
  await expect(panel.getByText('owner/test-restaurant', { exact: false })).toBeVisible();
  expect(operations.filter((action) => action !== 'removal_list')).toEqual(['removal_preview']);
  const confirm = panel.getByRole('button', { name: 'Confirmar y suspender restaurante' });
  await expect(confirm).toBeDisabled();
  await panel.getByLabel('Escribe test para confirmar').fill('incorrecto');
  await panel.getByRole('checkbox').check();
  await expect(confirm).toBeDisabled();
  await panel.getByLabel('Escribe test para confirmar').fill('test');
  await confirm.click();
  await expect(
    panel.getByText('Repositorio y GitHub Pages pendientes', { exact: false }),
  ).toBeVisible();
  await expect(panel.getByRole('timer')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Continuar eliminación' })).toBeDisabled();
  expect(operations.filter((action) => action !== 'removal_list')).toEqual([
    'removal_preview',
    'removal_start',
  ]);
});

test('la administración no ofrece eliminación al propietario', async ({ page }) => {
  await mockedWorkspace(page);
  await page.goto('/administration');
  await expect(page.getByText('No tienes acceso a esta sección')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Eliminar un restaurante' })).toHaveCount(0);
  await expect(page.getByText('Historial de eliminaciones', { exact: true })).toHaveCount(0);
});

test('el propietario configura y publica sus propios datos legales con el módulo editorial desactivado', async ({
  page,
}) => {
  await mockedWorkspace(page, false, false);
  const fields: Record<string, string> = {
    'Nombre o razón social del titular': 'Titular de ensayo',
    'NIF/CIF': 'IDENTIFICADOR DE ENSAYO',
    'Domicilio fiscal': 'Domicilio de ensayo',
    'Correo de contacto legal': 'legal@example.test',
    'Responsable del tratamiento': 'Responsable de ensayo',
    'Aviso legal': 'Aviso para la prueba.',
    'Política de privacidad': 'Privacidad para la prueba.',
    'Política de cookies': 'Cookies para la prueba.',
  };
  let saved: Record<string, unknown> | undefined;
  let published = false;
  await page.route(`https://${project}.supabase.co/functions/v1/content`, async (route) => {
    const input = route.request().postDataJSON();
    expect(input).toMatchObject({ restaurantId, kind: 'legal', id: 'restaurant-legal' });
    if (input.action === 'save') saved = input.document;
    if (input.action === 'publish') {
      expect(input.draftRev).toBe('draft-legal');
      published = true;
    }
    await route.fulfill({
      json: {
        id: 'restaurant-legal',
        kind: 'legal',
        visualContractVersion: 2,
        permissions: { contractVersion: 1, manageDesign: false, designDraft: false },
        draftRev: saved && !published ? 'draft-legal' : null,
        publishedRev: published ? 'published-legal' : null,
        document: saved ?? {},
      },
    });
  });
  await page.goto('/content/legal/restaurant-legal');
  await expect(
    page.getByRole('heading', { name: 'Legal y privacidad', exact: true }),
  ).toBeVisible();
  for (const [label, value] of Object.entries(fields)) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await page.getByLabel('Confirmo la revisión de los datos y textos antes de publicarlos').check();
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await expect.poll(() => saved?.ownerName).toBe('Titular de ensayo');
  expect(saved).toMatchObject({ taxId: 'IDENTIFICADOR DE ENSAYO', reviewed: true });
  await page.getByRole('button', { name: /^Publicar cambios/ }).click();
  await resolveConfirmation(page, true);
  await expect.poll(() => published).toBe(true);
});

test('guarda una página incompleta, conserva la edición al abrir la guía y enfoca la validación al publicar', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.setViewportSize({ width: 768, height: 960 });
  await page.goto('/content/page/page1');
  await page.getByText('Bloques y composición de la página', { exact: true }).click();
  await page.getByText('Biblioteca de componentes', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Añadir Imagen y texto' })).toBeVisible();
  await page.screenshot({ path: 'test-results/biblioteca-componentes.png', fullPage: true });
  await page.getByRole('searchbox', { name: 'Buscar componentes' }).fill('Imagen y texto');
  await page.getByRole('button', { name: 'Añadir Imagen y texto' }).click();
  const panel = page.locator('.block-panel').last();
  await panel.getByRole('button', { name: 'Ver documentación de Imagen y texto' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(panel).toBeVisible();
  await panel.locator('summary').click();
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/borrador-contextual.png', fullPage: true });
  await page.reload();
  await page.getByText('Bloques y composición de la página', { exact: true }).click();
  await expect(panel).toBeVisible();
  if ((await panel.getAttribute('open')) !== null) await panel.locator('summary').click();
  await page.getByRole('button', { name: /^Publicar cambios/ }).click();
  await expect(panel).toHaveAttribute('open', '');
  await expect(panel.getByText('Completa este campo antes de publicar.').first()).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Revisa los campos indicados');
  expect(errors.filter((line) => line.includes('invalid form control'))).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});

test('propietario añade, configura y publica bloques en una página nueva', async ({ page }) => {
  const fixture = await mockedWorkspace(page);
  await page.goto('/content/page/new');
  await page.getByRole('textbox', { name: /^Título\s*\*$/ }).fill('Página nueva de ensayo');
  await page.getByText('URL, buscadores y navegación', { exact: true }).click();
  await page.getByRole('textbox', { name: /Identificador de la URL/ }).fill('nueva-pagina');
  await page.getByRole('textbox', { name: 'Título SEO *', exact: true }).fill('Página nueva');
  await page.getByRole('textbox', { name: /Descripción \(máximo/ }).fill('Descripción de ensayo');
  await page.getByText('Bloques y composición de la página', { exact: true }).click();
  await page.getByRole('button', { name: 'Añadir componente', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Buscar componentes' });
  await expect(search).toBeFocused();
  await search.fill('Presentacion');
  await page.getByRole('button', { name: 'Añadir Hero / Presentación' }).click();
  const block = page.locator('.block-editor .block-panel');
  await expect(block.locator('summary')).toBeFocused();
  await block.getByRole('textbox', { name: /^Título\s*\*$/ }).fill('Hero de ensayo');
  await block.getByRole('combobox', { name: 'Presentación', exact: true }).selectOption('split');
  await search.fill('Separador');
  await page.getByRole('button', { name: 'Añadir Separador' }).click();
  await page.getByRole('button', { name: 'Subir bloque 2' }).click();
  await expect(block.first().locator('summary')).toContainText('Separador');
  await page.getByRole('button', { name: 'Quitar bloque 1', exact: true }).click();
  await resolveConfirmation(page, true);
  await expect(block).toHaveCount(1);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page).toHaveURL(/new-generated$/);
  expect(fixture.published().blocks).toHaveLength(0);
  await page.getByRole('button', { name: /^Publicar cambios/ }).click();
  await resolveConfirmation(page, true);
  await expect
    .poll(() => fixture.published().blocks)
    .toMatchObject([{ _type: 'hero', variant: 'split', title: 'Hero de ensayo' }]);
  await page.reload();
  await page.getByText('Bloques y composición de la página', { exact: true }).click();
  await expect(block.getByRole('combobox', { name: 'Presentación', exact: true })).toHaveValue(
    'split',
  );
  await expect(page.getByRole('link', { name: 'Gestión de módulos' })).toHaveCount(0);
});

test('la composición original requiere confirmación y puede restaurarse desde el editor del propietario', async ({
  page,
}) => {
  const fixture = await mockedWorkspace(page, false, true, false, true);
  await page.goto('/content/page/page1');
  await page.getByText('Bloques y composición de la página', { exact: true }).click();
  await expect(page.getByText('Composición original', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Añadir componente', exact: true }).click();
  const add = page.getByRole('button', { name: 'Añadir Separador' });
  await add.click();
  await expect(page.locator('.editorial-confirm')).toContainText(
    'El contenido original se conservará',
  );
  await resolveConfirmation(page, false);
  await expect(page.locator('.block-editor .block-panel')).toHaveCount(0);
  await add.click();
  await resolveConfirmation(page, true);
  await expect(page.getByText('Composición personalizada', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  expect(fixture.published().blocks).toEqual([]);
  await page.getByRole('button', { name: /^Publicar cambios/ }).click();
  await resolveConfirmation(page, true);
  await expect.poll(() => fixture.published().blocks).toHaveLength(1);
  await page.reload();
  await page.getByText('Bloques y composición de la página', { exact: true }).click();
  await expect(page.getByText('Composición personalizada', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quitar bloque 1' }).click();
  await expect(page.locator('.editorial-confirm')).toContainText(
    'se recuperará la composición original',
  );
  await resolveConfirmation(page, true);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  await page.getByRole('button', { name: /^Publicar cambios/ }).click();
  await resolveConfirmation(page, true);
  await expect.poll(() => fixture.published().blocks).toEqual([]);
  expect(fixture.published().composition).toEqual({
    hero: { caption: 'Texto original de ensayo' },
  });
});

for (const width of [1440, 768, 390, 320]) {
  test(`biblioteca global para el propietario en ${width} px`, async ({ page }) => {
    await mockedWorkspace(page);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/content/page/page1');
    await page.getByRole('textbox', { name: /^Título\s*\*$/ }).fill('Cambio local protegido');
    await page.getByText('Bloques y composición de la página', { exact: true }).click();
    const banner = page.getByRole('button', {
      name: 'Ver documentación de componentes',
      exact: true,
    });
    await banner.click();
    let dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Cerrar documentación' })).toBeFocused();
    await dialog.getByRole('searchbox').fill('Galeria');
    await dialog.locator('summary').click();
    await expect(dialog.getByRole('heading', { name: 'Qué puedes configurar' })).toBeVisible();
    await expect(dialog.getByRole('img')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(banner).toBeFocused();
    await expect(page.getByRole('textbox', { name: /^Título\s*\*$/ })).toHaveValue(
      'Cambio local protegido',
    );
    await page.getByRole('button', { name: 'Añadir componente', exact: true }).click();
    const grid = page.locator('.component-grid');
    await expect(grid.locator('> li')).toHaveCount(10);
    const previews = await grid
      .locator('.component-preview')
      .evaluateAll((nodes) =>
        nodes.map((node) => [node.getAttribute('data-type'), node.textContent].join(' · ')),
      );
    expect(new Set(previews).size).toBe(10);
    expect(
      await grid
        .locator('.component-card-actions')
        .first()
        .evaluate((el) => getComputedStyle(el).flexDirection),
    ).toBe('column');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    await grid.screenshot({
      path: `test-results/biblioteca-${width}.png`,
      style: '.save-bar { position: static; }',
    });
    const search = page.getByRole('searchbox', { name: 'Buscar componentes' });
    await search.fill('sin resultados');
    await expect(
      page.getByText('No hay componentes que coincidan con tu búsqueda.', { exact: true }),
    ).toBeVisible();
    await search.fill('Galería');
    const trigger = grid.getByRole('button', { name: 'Ver documentación de Galería', exact: true });
    await trigger.focus();
    await page.keyboard.press('Enter');
    dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Galería', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cerrar documentación' })).toBeFocused();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await dialog.screenshot({ path: `test-results/guia-galeria-${width}.png` });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    expect(errors).toEqual([]);
  });
}

test('Super Admin asigna varios restaurantes en una invitación aislada', async ({ page }) => {
  await mockedWorkspace(page, true);
  let assignments: unknown;
  await page.route('**/functions/v1/platform-admin', async (route) => {
    const { operation, payload } = route.request().postDataJSON();
    if (operation === 'directory_invite') assignments = payload.restaurants;
    await route.fulfill({
      json: operation === 'directory_invite' ? { sent: true } : { users: [], invitations: [] },
    });
  });
  await page.goto('/administration/users');
  await expect(page.getByRole('heading', { name: 'Usuarios e invitaciones' })).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Navegación del espacio' })
      .getByText('Administración', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Correo electrónico').fill('client@example.test');
  await page.getByLabel('Restaurante de prueba', { exact: true }).check();
  await page.getByLabel('Segundo restaurante', { exact: true }).check();
  await expect(page.getByLabel('Rol en Segundo restaurante')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('menu-y-usuarios.png'), fullPage: true });
  await page.getByRole('button', { name: 'Invitar o asignar acceso' }).click();
  await expect(page.getByText('Invitación enviada.')).toBeVisible();
  expect(assignments).toEqual([
    { restaurant_id: restaurantId, role: 'restaurant_owner' },
    { restaurant_id: b, role: 'restaurant_owner' },
  ]);
});

test('el wizard del Blog formatea solo la selección y conserva el borrador al recargar', async ({
  page,
}) => {
  const workspace = await mockedWorkspace(page, false, true, true);
  await page.route('**/rest/v1/restaurant_integrations?*', (route) =>
    route.fulfill({
      json: [
        {
          id: b,
          restaurant_id: restaurantId,
          provider: 'sanity',
          external_project_id: 'blogfixture',
          external_dataset: 'production',
        },
      ],
    }),
  );
  await page.route('https://cdn.sanity.io/images/blogfixture/**', (route) =>
    route.fulfill({ path: 'tests/fixtures/restaurant-logo.png', contentType: 'image/png' }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/content/post');
  await page.getByText('Experiencias', { exact: true }).click();
  const body = page.getByRole('textbox', { name: 'Contenido de la entrada *' });
  await expect(body).toHaveText('Texto de ensayo');
  await body.press('Home');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
  const underline = page.getByRole('button', { name: 'Subrayado' });
  await underline.click();
  await expect(body.locator('u')).toHaveText('Texto');
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(body.locator('u')).toHaveCount(0);
  await page.getByRole('button', { name: 'Rehacer' }).click();
  await expect(body.locator('u')).toHaveText('Texto');
  for (const name of ['Negrita', 'Cursiva', 'Tachado'])
    await page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Enlace', exact: true }).click();
  await page.getByRole('textbox', { name: 'Dirección del enlace' }).fill('/carta/');
  await page.getByRole('button', { name: 'Aplicar enlace' }).click();
  await expect(body.locator('a')).toHaveAttribute('href', '/carta/');
  await expect(body.locator('s')).toHaveText('Texto');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText(/Estos cambios todavía no son públicos/)).toBeVisible();
  expect(workspace.published().body?.[0].children[0].marks).toEqual([]);
  await page.reload();
  await expect(body.locator('u')).toHaveText('Texto');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('heading', { name: 'Portada', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(
    page.getByRole('article', { name: 'Vista previa de la entrada' }).locator('u'),
  ).toHaveText('Texto');
  const review = page.getByRole('article', { name: 'Vista previa de la entrada' });
  await expect(review.getByRole('img', { name: 'Mesa preparada' })).toBeVisible();
  await review.locator('img').evaluate((image: HTMLImageElement) => image.decode());
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    if (width !== 320)
      await page.screenshot({
        path: test.info().outputPath(`blog-revision-${width}.png`),
        fullPage: true,
      });
  }
  await page.getByRole('button', { name: /Publicar cambios/ }).click();
  await resolveConfirmation(page, true);
  await expect
    .poll(
      () => workspace.published().body?.[0].children.find((span) => span.text === 'Texto')?.marks,
    )
    .toEqual(expect.arrayContaining(['underline', 'strong', 'em', 'strike-through']));
  expect(
    workspace.published().body?.[0].children.find((span) => span.text === ' de ensayo')?.marks,
  ).toEqual([]);
  await test.info().attach('publicacion-portable-text', {
    body: JSON.stringify(workspace.published()),
    contentType: 'application/json',
  });
});

test('el Blog guarda borradores incompletos y valida cada paso sin exigir SEO opcional', async ({
  page,
}) => {
  await mockedWorkspace(page, false, true, true);
  await page.goto('/content/post/new');
  const next = page.getByRole('button', { name: 'Siguiente' });
  const title = page.getByRole('textbox', { name: 'Título de la entrada *' });
  await next.click();
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await title.fill('Nueva entrada');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page).toHaveURL(/post\/new-generated$/);
  await page.reload();
  await expect(title).toHaveValue('Nueva entrada');
  await page.getByRole('textbox', { name: 'Resumen *' }).fill('Resumen editorial');
  const body = page.getByRole('textbox', { name: 'Contenido de la entrada *' });
  await body.fill('Escribimos la entrada después de guardar');
  await next.click();
  await expect(page.getByRole('heading', { name: 'Portada', exact: true })).toBeVisible();
  await next.click();
  await expect(page.locator('.editorial-field-error')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText(/Estos cambios todavía no son públicos/)).toBeVisible();
});

test('Administración recupera un borrado parcial de sus checkpoints y usa un selector', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  await page.route('**/rest/v1/restaurants?*', (route) =>
    route.fulfill({
      json: [
        { id: restaurantId, name: 'Restaurante de prueba', slug: 'test', status: 'active' },
        { id: b, name: 'Segundo restaurante', slug: 'second', status: 'suspended' },
      ],
    }),
  );

  const calls: string[] = [];
  await page.route('**/functions/v1/platform-admin', async (route) => {
    const { operation } = route.request().postDataJSON();
    calls.push(operation);
    if (operation === 'removal_verify_sanity') {
      return route.fulfill({
        status: 409,
        json: {
          error:
            'Dataset en la API de contenido de Sanity (HTTP 404) no devolvió evidencia válida de la baja.',
        },
      });
    }

    await route.fulfill({
      json: [
        {
          plan: {
            restaurant_id: b,
            slug: 'second',
            name: 'Segundo restaurante',
            project_id: 'pfixture',
            dataset: 'production',
            repository: 'owner/second-fixture',
            repository_id: '123',
            domain: 'www.restaurante.example',
            blocked: null,
            memberships: 1,
            invitations: 1,
          },
          stage: 'sanity',
          attempts: 2,
          available_at: '2020-12-01T22:00:00Z',
          updated_at: '2020-12-01T22:01:00Z',
          busy: false,
          error_code: 'permissions',
        },
      ],
    });
  });
  await page.goto('/administration');
  await expect(page.getByLabel('Restaurante', { exact: true })).toHaveValue(b);
  await expect(page.getByRole('combobox')).toHaveCount(1);
  const panel = page.getByRole('region', { name: 'Eliminar un restaurante' });
  await expect(panel.getByText(/Eliminación parcial/)).toBeVisible();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Repositorio GitHub' })).toContainText(
    'Completado',
  );
  await expect(panel.getByRole('listitem').filter({ hasText: 'Proyecto Sanity' })).toContainText(
    'Error',
  );
  await expect(panel.getByRole('alert')).toContainText('SANITY_PROVISIONER_TOKEN');
  await expect(
    panel.getByRole('link', { name: 'Abrir proyecto en Sanity Manage ↗' }),
  ).toHaveAttribute('href', 'https://www.sanity.io/manage/project/pfixture');
  await expect(
    panel.getByRole('button', { name: 'Verificar eliminación y continuar' }),
  ).toBeEnabled();
  await panel.getByRole('button', { name: 'Verificar eliminación y continuar' }).click();
  await expect(page.getByRole('alert')).toHaveText(/Dataset en la API de contenido de Sanity/);
  await expect(panel.getByText('Eliminación parcial.', { exact: false })).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath('administracion-eliminacion.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: test.info().outputPath('administracion-eliminacion-movil.png'),
    fullPage: true,
  });
  await page.getByText('Estado del restaurante', { exact: true }).click();
  await expect(
    page.getByText('Restaurante en eliminación. Su estado no se puede cambiar.'),
  ).toBeVisible();
  await page.getByLabel('Restaurante', { exact: true }).selectOption(restaurantId);
  await expect(page.getByText('Eliminación parcial.', { exact: false })).toHaveCount(0);
  await page.goto('/administration/modules');
  await page.getByLabel('Restaurante', { exact: true }).selectOption(restaurantId);
  await expect(page.getByRole('heading', { name: 'Blog' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Reservas' })).toHaveCount(0);
  expect([...new Set(calls)]).toEqual(['removal_list', 'removal_verify_sanity']);
});

test('el Super Admin confirma el DNS de un expediente previo y lo consulta en el historial', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  await page.route('**/rest/v1/restaurants?*', (route) =>
    route.fulfill({
      json: [{ id: restaurantId, name: 'Restaurante de prueba', slug: 'test', status: 'active' }],
    }),
  );
  let closed = false;
  const job = {
    plan: {
      restaurant_id: b,
      slug: 'second',
      name: 'Segundo restaurante',
      project_id: 'pfixture',
      dataset: 'production',
      repository: 'owner/second-fixture',
      repository_id: '123',
      domain: 'www.restaurante.example',
      blocked: null,
      memberships: 1,
      invitations: 1,
    },
    stage: 'completed',
    attempts: 2,
    available_at: '2026-12-10T10:00:00Z',
    updated_at: '2026-12-10T10:00:00Z',
    busy: false,
    error_code: null,
    created_at: '2026-12-10T09:00:00Z',
    technical_completed_at: '2026-12-10T10:00:00Z',
    dns_confirmed_at: null as string | null,
  };
  const withoutDomain = {
    ...job,
    plan: {
      ...job.plan,
      restaurant_id: '00000000-0000-4000-8000-000000000221',
      slug: 'local',
      name: 'Sin dominio',
      domain: null,
      repository: null,
      repository_id: null,
    },
  };
  const calls: string[] = [];
  await page.route('**/functions/v1/platform-admin', async (route) => {
    const { operation, payload } = route.request().postDataJSON();
    calls.push(operation);
    if (operation === 'removal_list') return route.fulfill({ json: closed ? [] : [job] });
    if (operation === 'removal_history') return route.fulfill({ json: [job, withoutDomain] });
    expect(operation).toBe('removal_confirm_dns');
    expect(payload).toEqual({ restaurant_id: b });
    closed = true;
    job.dns_confirmed_at = '2026-12-10T11:00:00Z';
    return route.fulfill({ json: job });
  });
  await page.goto('/administration');
  const selector = page.getByLabel('Restaurante', { exact: true });
  await expect(selector).toHaveValue(b);
  await expect(page.getByText('Eliminación técnica completada', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar retirada de DNS' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Restaurante eliminado correctamente' }),
  ).toBeVisible();
  await expect(selector.locator('option[value="' + b + '"]')).toHaveCount(0);
  await page.goto('/administration/removals');
  await page.getByText('Segundo restaurante', { exact: true }).click();
  await expect(page.getByText(/Retirada confirmada el/)).toBeVisible();
  await expect(page.getByText('owner/second-fixture', { exact: false })).toBeVisible();
  await page.getByText('Sin dominio', { exact: true }).click();
  await expect(page.getByText('No aplica', { exact: true })).toBeVisible();
  expect([...new Set(calls)]).toEqual(['removal_list', 'removal_confirm_dns', 'removal_history']);
});

test('propietario corrige una traducción desde el editor y conserva el flujo de borrador', async ({
  page,
}) => {
  await mockedWorkspace(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let saved: Record<string, unknown> | undefined;
  await page.route('**/functions/v1/translations', async (route) => {
    const input = route.request().postDataJSON();
    expect(input.restaurantId).toBe(restaurantId);
    if (input.action === 'status') {
      return route.fulfill({
        json: [{ language: 'en', enabled: true, state: 'available', error_code: null }],
      });
    }
    if (input.action === 'editor') {
      return route.fulfill({
        json: {
          revision: 'published-1',
          fields: [
            {
              source: 'Experiencias',
              text: saved?.text ?? 'Experiences',
              path: '["title"]',
              origin: saved ? 'manual' : 'automatic',
              sourceHash: 'a'.repeat(64),
              stale: false,
            },
          ],
        },
      });
    }
    expect(input.action).toBe('edit');
    saved = input;
    return route.fulfill({ json: { saved: true } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/content/page');
  await page.getByRole('link', { name: /^Experiencias Publicado/ }).click();
  await page.getByText('Traducciones', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Idioma', exact: true }).selectOption('en');
  await page
    .getByRole('combobox', { name: 'Texto original', exact: true })
    .selectOption('["title"]');
  await expect(page.getByText('Traducción automática')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Habilitar English' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Traducción', exact: true }).fill('Dining experiences');
  await page.getByRole('button', { name: 'Guardar traducción revisada' }).click();
  await expect(
    page.getByText('Traducción guardada en el borrador.', { exact: false }),
  ).toBeVisible();
  expect(saved).toMatchObject({ language: 'en', text: 'Dining experiences', path: '["title"]' });
  expect(errors).toEqual([]);
  await page.screenshot({ path: 'test-results/localization-editor-mobile.png', fullPage: true });
});

test('Super Admin consulta el consumo mensual y lo actualiza al traducir y cambiar de restaurante', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  await page.route('**/functions/v1/platform-admin', (route) => route.fulfill({ json: [] }));
  let first = 1185;
  let configured = false;
  await page.route('**/functions/v1/translations', async (route) => {
    const input = route.request().postDataJSON();
    if (input.action === 'configure') {
      expect(input.restaurantId).toBe(restaurantId);
      configured = true;
      first += 33;
    }
    if (input.action === 'usage') {
      const selected = input.restaurantId === restaurantId;
      return route.fulfill({
        json: {
          month: '2026-12-01',
          restaurantCharacters: selected ? first : 0,
          languages: selected ? [{ language: 'en', characters: first }] : [],
          platformCharacters: first + 2000,
          azureQuota: 2_000_000,
          preventiveLimit: 1_800_000,
        },
      });
    }
    return route.fulfill({
      json: configured
        ? [{ language: 'en', enabled: true, state: 'available', error_code: null }]
        : [],
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/administration');
  const selector = page.getByLabel('Restaurante', { exact: true });
  await selector.selectOption(restaurantId);
  await page.goto('/administration/modules');
  await page.getByLabel('Restaurante', { exact: true }).selectOption(restaurantId);
  const usage = page.getByRole('region', { name: 'Consumo de traducción' });
  await expect(usage).toContainText('diciembre de 2026');
  await expect(usage).toContainText('Restaurante1.185 caracteres');
  await expect(usage).toContainText('English1.185 caracteres');
  await expect(usage).toContainText('Límite preventivo1.800.000 caracteres');
  await expect(usage.getByRole('progressbar')).toHaveAttribute('max', '2000000');
  await expect(usage.getByRole('progressbar')).toHaveAttribute('value', '3185');
  await page.getByRole('button', { name: 'Habilitar English' }).click();
  await expect(usage).toContainText('Restaurante1.218 caracteres');
  await expect(usage.getByRole('progressbar')).toHaveAttribute('value', '3218');
  await selector.selectOption(b);
  await expect(usage).toContainText('Restaurante0 caracteres');
  await expect(usage).toContainText('Plataforma3.218 caracteres');
  await expect(usage.getByText('English', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('el idioma muestra el progreso real y confirma la retirada y la reactivación bajo el botón', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  await page.route('**/functions/v1/platform-admin', (route) => route.fulfill({ json: [] }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let state = 'available';
  let enabled = true;
  let deploying = false;
  let finishRequest: (() => void) | undefined;
  await page.route('**/functions/v1/translations', async (route) => {
    const input = route.request().postDataJSON();
    if (input.action === 'usage') {
      return route.fulfill({
        json: {
          month: '2026-12-01',
          restaurantCharacters: 1218,
          languages: [{ language: 'en', characters: 1218 }],
          platformCharacters: 1218,
          azureQuota: 2_000_000,
          preventiveLimit: 1_800_000,
        },
      });
    }
    if (input.action === 'configure') {
      expect(input.language).toBe('en');
      await new Promise<void>((resolve) => {
        finishRequest = resolve;
      });
      enabled = input.enabled;
      state = 'publishing';
    }
    return route.fulfill({
      json: [
        {
          language: 'en',
          enabled,
          state,
          deploying,
          error_code: null,
          updated_at: '2026-12-10T17:39:20Z',
        },
      ],
    });
  });
  await page.goto('/administration');
  await page.getByLabel('Restaurante', { exact: true }).selectOption(restaurantId);
  await page.goto('/administration/modules');
  await page.getByLabel('Restaurante', { exact: true }).selectOption(restaurantId);
  const languagesPanel = page.getByRole('region', { name: 'Idiomas de la web' });
  await page.clock.install();
  await languagesPanel.getByRole('button', { name: 'Deshabilitar English', exact: true }).click();
  const spinner = languagesPanel.locator('.status-banner-spinner');
  await expect(languagesPanel.getByText('Deshabilitando el idioma')).toBeVisible();
  await expect(spinner).toHaveCSS('animation-name', 'none');
  await expect.poll(() => !!finishRequest).toBe(true);
  finishRequest!();
  await expect(languagesPanel.getByText('Publicación automática solicitada')).toBeVisible();
  await expect(spinner).toHaveCount(0);
  deploying = true;
  await page.clock.fastForward(8000);
  await expect(languagesPanel.getByText('Actualizando la web', { exact: true })).toBeVisible();
  await expect(spinner).toHaveCount(1);
  deploying = false;
  state = 'disabled';
  await page.clock.fastForward(8000);
  await expect(languagesPanel.getByText('English retirado de la web')).toBeVisible();
  finishRequest = undefined;
  await languagesPanel.getByRole('button', { name: 'Habilitar English', exact: true }).click();
  await expect(languagesPanel.getByText('Preparando el idioma')).toBeVisible();
  await expect.poll(() => !!finishRequest).toBe(true);
  finishRequest!();
  await expect(languagesPanel.getByText('Publicación automática solicitada')).toBeVisible();
  state = 'available';
  await page.clock.fastForward(8000);
  await expect(languagesPanel.getByText('English disponible en la web')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Consumo de traducción' })).toContainText(
    'Restaurante1.218 caracteres',
  );
});

test('Vista general presenta analítica por periodo con datos agregados y cabe en móvil', async ({
  page,
}) => {
  await mockedWorkspace(page);
  const periods: number[] = [];
  await page.route('**/functions/v1/analytics', async (route) => {
    const input = route.request().postDataJSON();
    expect(input).toMatchObject({ action: 'report', restaurantId });
    expect(input.propertyId).toBeUndefined();
    periods.push(input.period);
    return route.fulfill({
      json: {
        state: 'available',
        updatedAt: '2026-12-10T20:00:00Z',
        report: {
          current: {
            visitors: input.period === 30 ? 234 : 21,
            visits: 302,
            views: 589,
            contacts: 12,
          },
          previous: { visitors: 180, visits: 267, views: 500, contacts: 8 },
          series: [
            { date: '20261208', visitors: 20, visits: 40 },
            { date: '20261209', visitors: 22, visits: 45 },
          ],
          countries: [
            { label: 'España', count: 200 },
            { label: 'Reino Unido', count: 34 },
          ],
          devices: [
            { label: 'mobile', count: 200 },
            { label: 'desktop', count: 102 },
          ],
          channels: [
            { label: 'organic', count: 180 },
            { label: 'direct', count: 122 },
          ],
          pages: [
            { label: 'carta', count: 210 },
            { label: 'inicio', count: 379 },
          ],
          languages: [
            { label: 'es', count: 210 },
            { label: 'en', count: 92 },
          ],
          contacts: [
            { label: 'click_whatsapp', count: 9 },
            { label: 'click_phone', count: 3 },
          ],
          menuViews: 210,
        },
      },
    });
  });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Analíticas web' });
  await expect(panel.getByText('234', { exact: true })).toBeVisible();
  await expect(
    panel.getByRole('img', { name: 'Evolución diaria de visitantes y visitas' }),
  ).toBeVisible();
  await expect(page.getByText('Lo esencial, a mano')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Preparar o reanudar analítica' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/analytics-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByLabel('Periodo').selectOption('7');
  await expect(panel.getByText('21', { exact: true })).toBeVisible();
  await panel.getByLabel('Periodo').selectOption('90');
  await expect.poll(() => [...new Set(periods)]).toEqual([30, 7, 90]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/analytics-mobile.png', fullPage: true });
});

test('Super Admin guarda, publica y restablece una personalización del restaurante seleccionado', async ({
  page,
}) => {
  await mockedWorkspace(page, true);
  let snapshot = {
    id: 'restaurant-settings',
    kind: 'settings',
    visualContractVersion: 2,
    semanticPalette: true,
    appearanceDraft: false,
    provisionedPreset: 'casual',
    permissions: { contractVersion: 1, manageDesign: true, designDraft: false },
    draftRev: null as string | null,
    publishedRev: 'pub',
    document: {
      name: 'Piloto local',
      tagline: 'Cocina local',
      concept: 'Concepto de ensayo',
      address: 'Dirección de ensayo',
      phone: '000',
      email: 'pilot@example.test',
      hours: [{ _key: 'h', days: 'Lunes', time: '12:00' }],
      isFictional: true,
      theme: { colors: {} },
    },
  };
  let published = snapshot.document;
  await page.route(`https://${project}.supabase.co/functions/v1/content`, async (route) => {
    const input = route.request().postDataJSON();
    expect(input.restaurantId).toBe(b);
    expect(input.kind).toBe('settings');
    if (input.action === 'save') {
      expect(input.publishedRev).toBe(snapshot.publishedRev);
      expect(input.scope).toBe('appearance');
      expect(input.document.email).toBeUndefined();
      snapshot = { ...snapshot, draftRev: 'draft', document: input.document };
    }
    if (input.action === 'publish') {
      expect(input.draftRev).toBe('draft');
      published = snapshot.document;
      snapshot = { ...snapshot, draftRev: null, publishedRev: 'published-again' };
    }
    await route.fulfill({ json: { ...snapshot, appearanceDraft: !!snapshot.draftRev } });
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/administration/settings?restaurante=${b}`);
  await page.getByText('Personalización visual', { exact: true }).click();
  await page.getByText('Personalización de colores', { exact: true }).click();
  await page.getByText('Colores avanzados', { exact: true }).click();
  const background = page.getByRole('textbox', { name: 'Valor de color: Fondo general' });
  await expect(background).toHaveAttribute('placeholder', '#fff4df');
  await background.fill('#112233');
  await expect(page.getByText(/combinaciones para revisar/)).toBeVisible();
  const card = page.locator('.palette-preview-card');
  await expect(card).toBeVisible();
  await page.getByRole('button', { name: 'Con foco', exact: true }).click();
  await expect(page.locator('.palette-preview .color-token-primary')).toHaveCSS(
    'outline-style',
    'solid',
  );
  await page.getByRole('button', { name: 'Al pasar el puntero', exact: true }).click();
  await expect(page.locator('.palette-preview')).toHaveAttribute('data-color-state', 'hover');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page
    .locator('.palette-preview')
    .screenshot({ path: 'test-results/paleta-existente-mobile.png' });
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  expect(published.theme.colors).toEqual({});
  await page.getByRole('button', { name: 'Publicar cambios ↗' }).click();
  await resolveConfirmation(page, true);
  await expect.poll(() => published.theme.colors).toEqual({ background: '#112233' });
  await page.getByRole('button', { name: 'Usar la paleta del diseño' }).click();
  await expect(background).toHaveValue('');
});

test('Super Admin conserva la consulta de dominio y versión', async ({ page }) => {
  await mockedWorkspace(page, true);
  const release = {
    template_key: 'restaurant-editorial',
    version: '0.3.0',
    source_commit: 'a'.repeat(40),
    distribution_hash: 'b'.repeat(64),
    configuration_contract: 1,
    content_contract: 'salitre-v1',
    visual_contract: 2,
  };
  await page.route(`https://${project}.supabase.co/rest/v1/template_releases*`, (route) =>
    route.fulfill({ json: [release] }),
  );
  await page.route(`https://${project}.supabase.co/rest/v1/restaurant_websites*`, (route) =>
    route.fulfill({
      json: {
        restaurant_id: restaurantId,
        installed_template_key: release.template_key,
        installed_version: release.version,
        desired_template_key: null,
        desired_version: null,
        revision: 1,
        verified_run_id: '123',
        verified_at: '2026-11-01T00:00:00Z',
      },
    }),
  );
  let domainStatus = 'dns_pending';
  let hostname = 'reservas.example.test';
  let phase = 'dns';
  let domainDispatches = 0;
  await page.route(`https://${project}.supabase.co/rest/v1/restaurant_domains*`, (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('restaurant_id')).toBe('eq.' + restaurantId);
    return route.fulfill({
      json: {
        hostname,
        mode: 'subdomain',
        target: 'restaurant-owner.github.io',
        status: domainStatus,
        records: [{ type: 'CNAME', name: hostname, value: 'restaurant-owner.github.io' }],
      },
    });
  });
  await page.route('**/functions/v1/restaurant-provisioning', async (route) => {
    const { operation, payload } = route.request().postDataJSON();
    expect(payload.restaurant_id).toBe(restaurantId);
    if (operation === 'domain_configure') {
      hostname = payload.hostname;
      const apex = hostname === 'example.com';
      expect(payload.mode).toBe(apex ? 'apex' : 'subdomain');
      domainStatus = 'dns_pending';
      return route.fulfill({
        json: {
          hostname,
          mode: payload.mode,
          target: 'restaurant-owner.github.io',
          status: domainStatus,
          records: apex
            ? [
                { type: 'A', name: hostname, value: '185.199.108.153' },
                { type: 'AAAA', name: hostname, value: '2606:50c0:8000::153' },
              ]
            : [{ type: 'CNAME', name: hostname, value: 'restaurant-owner.github.io' }],
        },
      });
    }
    if (operation === 'website_domain_publish') {
      ++domainDispatches;
      expect(phase).toBe('ready_to_deploy');
      return route.fulfill({ json: { dispatched: true } });
    }
    expect(operation).toBe('website_domain_status');
    return route.fulfill({ json: { phase, https: phase !== 'dns' } });
  });
  await page.goto('/administration/settings');
  await expect(page.getByText(`${hostname} · Pendiente de verificación`)).toBeVisible();
  await expect(page.getByRole('link', { name: hostname })).toHaveCount(0);
  await page.getByLabel('Dirección de la web').fill('example.com');
  await expect(page.getByText('Dominio raíz · registros A y AAAA', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Guardar dominio' }).click();
  const records = page.getByRole('list', { name: 'Registros DNS' });
  await expect(records).toContainText('185.199.108.153');
  await expect(records).toContainText('2606:50c0:8000::153');
  await expect(records).not.toContainText('CNAME');
  await page.getByLabel('Dirección de la web').fill('www.otra-direccion.example');
  await page.getByRole('button', { name: 'Guardar dominio' }).click();
  await expect(
    page.getByText('www.otra-direccion.example · Pendiente de verificación'),
  ).toBeVisible();
  await expect(records).toContainText('CNAME');
  await expect(records).not.toContainText('185.199.108.153');
  await page.getByRole('button', { name: 'Verificar DNS y HTTPS' }).click();
  await expect(page.getByText('DNS pendiente.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publicar dominio' })).toHaveCount(0);
  phase = 'ready_to_deploy';
  await page.getByRole('button', { name: 'Verificar DNS y HTTPS' }).click();
  await page.getByRole('button', { name: 'Publicar dominio' }).click();
  await resolveConfirmation(page, true);
  await expect(page.getByText('Despliegue solicitado.', { exact: false })).toBeVisible();
  expect(domainDispatches).toBe(1);
  domainStatus = 'verified';
  await page.reload();
  await expect(page.getByRole('link', { name: hostname })).toHaveAttribute(
    'href',
    `https://${hostname}/`,
  );
  await expect(page.getByText('Instalada: restaurant-editorial · 0.3.0')).toBeVisible();
  await expect(page.getByLabel('Versión aprobada del template')).toBeVisible();
});

test('Carta conserva enlaces directos y filtros, y el menú es accesible en cinco anchos', async ({
  page,
}) => {
  await mockedWorkspace(page, false, true, true);
  await page.route('**/functions/v1/content', async (route) => {
    const { action, kind } = route.request().postDataJSON();
    if (action !== 'list' || !['dish', 'category'].includes(kind)) return route.fallback();
    return route.fulfill({
      json:
        kind === 'category'
          ? [{ id: 'mains', title: 'Principales', published: true, draft: false }]
          : [
              {
                id: 'dish1',
                title: 'Papas con mojo',
                published: true,
                draft: false,
                price: 8.5,
                categoryId: 'mains',
                available: true,
              },
              {
                id: 'dish2',
                title: 'Sopa',
                published: true,
                draft: true,
                price: 7,
                categoryId: 'mains',
                available: false,
              },
            ],
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/content/dish');
  await expect(page.getByRole('heading', { name: 'Platos' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Papas con mojo/ })).toContainText('Principales');
  await expect(page.getByRole('link', { name: /Papas con mojo/ })).toContainText(/8,50/);
  await page.getByLabel('Disponibilidad', { exact: true }).selectOption('yes');
  await expect(page.getByRole('link', { name: /Sopa/ })).toHaveCount(0);
  await page.getByLabel('Disponibilidad', { exact: true }).selectOption('');
  await expect(page.getByRole('link', { name: /Sopa/ })).toBeVisible();
  await page.getByLabel('Estado editorial').selectOption('pending');
  await expect(page.getByRole('link', { name: /Papas con mojo/ })).toHaveCount(0);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const menu = page.getByRole('button', { name: 'Menú', exact: true });
    if (width <= 1024) await menu.click();
    const navigation = page.getByRole('navigation', { name: 'Navegación del espacio' });
    await expect(navigation.getByRole('link', { name: 'Platos', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(navigation.getByRole('button', { name: 'Plegar Carta' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(navigation.getByRole('link', { name: 'Blog', exact: true })).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Ver mi web' })).toHaveAttribute(
      'href',
      'https://restaurant.example.test/',
    );
    await expect(navigation.getByRole('link', { name: /Módulos|Administración/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: test.info().outputPath(`carta-${width}.png`), fullPage: true });
    if (width <= 1024) {
      await page.keyboard.press('Escape');
      await expect(menu).toBeFocused();
    }
  }
  expect(errors).toEqual([]);
  await page.getByLabel('Restaurante', { exact: true }).selectOption(b);
  await expect(page.getByRole('link', { name: 'Ver mi web' })).toHaveCount(0);
  await page.goto('/content/post');
  await expect(
    page.getByRole('heading', { name: 'Este espacio no está disponible.' }),
  ).toBeVisible();
});

test('Idiomas es una consulta editorial sin acciones ni datos de consumo para clientes', async ({
  page,
}) => {
  await mockedWorkspace(page);
  const actions: string[] = [];
  await page.route('**/functions/v1/translations', async (route) => {
    const input = route.request().postDataJSON();
    actions.push(input.action);
    expect(input.restaurantId).toBe(restaurantId);
    return route.fulfill({
      json: [{ language: 'en', enabled: true, state: 'available', error_code: null }],
    });
  });
  await page.goto('/settings/languages');
  await expect(page.getByRole('heading', { name: 'Idiomas', exact: true })).toBeVisible();
  await expect(page.getByText('English', { exact: true })).toBeVisible();
  await expect(page.getByText('Español · Idioma principal', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /habilitar|reanudar/i })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Consumo de traducción' })).toHaveCount(0);
  expect([...new Set(actions)]).toEqual(['status']);
  await page.screenshot({ path: test.info().outputPath('idiomas-cliente.png'), fullPage: true });
});

test('editor del plato prioriza precio y disponibilidad y conserva los dos campos de alérgenos', async ({
  page,
}) => {
  await mockedWorkspace(page);
  let snapshot = {
    id: 'dish1',
    kind: 'dish',
    publishedRev: 'before',
    draftRev: null as string | null,
    document: {
      name: 'Papas con mojo',
      description: 'Papas y mojo',
      price: 8.5,
      category: { _type: 'reference', _ref: 'mains' },
      available: true,
      visible: true,
      order: 1,
      allergenCodes: ['nuts'],
      allergens: ['Trazas indicadas por cocina'],
    },
  };
  await page.route('**/functions/v1/content', async (route) => {
    const input = route.request().postDataJSON();
    if (input.kind === 'category' && input.action === 'list') {
      return route.fulfill({
        json: [{ id: 'mains', title: 'Principales', published: true, draft: false }],
      });
    }
    if (input.kind !== 'dish') return route.fallback();
    expect(input.restaurantId).toBe(restaurantId);
    if (input.action === 'save') {
      expect(input.publishedRev).toBe('before');
      snapshot = { ...snapshot, draftRev: 'edited', document: input.document };
    }
    return route.fulfill({ json: snapshot });
  });
  await page.goto('/content/dish/dish1');
  const mainFields = page.getByRole('group', { name: 'Información principal' });
  await expect(mainFields.getByRole('spinbutton', { name: /Precio/ })).toHaveValue('8.5');
  await expect(mainFields.getByRole('combobox', { name: /Categoría/ })).toHaveValue('mains');
  await expect(mainFields.getByRole('checkbox', { name: 'Disponible', exact: true })).toBeChecked();
  const allergens = page.getByRole('group', { name: 'Alérgenos', exact: true });
  await expect(allergens.getByRole('checkbox')).toHaveCount(14);
  await expect(allergens.getByRole('textbox')).toHaveValue('Trazas indicadas por cocina');
  await expect(page.getByRole('button', { name: /^Publicar cambios/ })).toBeDisabled();
  await mainFields.getByRole('spinbutton', { name: /Precio/ }).fill('9.5');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(
    page.getByText('Borrador guardado. Estos cambios todavía no son públicos.'),
  ).toBeVisible();
  expect(snapshot.document).toMatchObject({
    price: 9.5,
    allergenCodes: ['nuts'],
    allergens: ['Trazas indicadas por cocina'],
  });
  await expect(page.getByRole('button', { name: /^Publicar cambios/ })).toBeEnabled();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: test.info().outputPath(`editar-plato-${width}.png`),
      fullPage: true,
    });
  }
});

test('Páginas públicas retira y restaura la ruta opcional con confirmación y revisión esperada', async ({
  page,
}) => {
  await mockedWorkspace(page);
  let revision: string | null = null;
  let enabled = true;
  let operationId: string | undefined;
  const mutations: boolean[] = [];
  await page.route('**/functions/v1/content', async (route) => {
    const input = route.request().postDataJSON();
    if (!['page_availability', 'set_page_availability'].includes(input.action))
      return route.fallback();
    expect(input.restaurantId).toBe(restaurantId);
    if (input.action === 'set_page_availability') {
      expect(input.key).toBe('route:restaurante');
      expect(input.revision).toBe(revision);
      operationId = input.operationId;
      enabled = input.enabled;
      mutations.push(enabled);
      revision = `rev-${mutations.length}`;
    }
    return route.fulfill({
      json: {
        supported: true,
        revision,
        pages: [{ key: 'route:restaurante', title: 'Historia y chef', published: true, enabled }],
        publicationId: operationId,
      },
    });
  });
  await page.route('**/functions/v1/publications', async (route) => {
    const input = route.request().postDataJSON();
    return route.fulfill({
      json:
        input.documentId === 'restaurant-page-availability' && operationId
          ? [
              {
                id: operationId,
                restaurant_id: restaurantId,
                actor_id: userId,
                document_id: input.documentId,
                action: 'publish',
                state: 'updated',
                error_code: null,
                created_at: '2026-12-14T12:00:00Z',
                accepted_at: '2026-12-14T12:00:00Z',
                completed_at: '2026-12-14T12:01:00Z',
                run_id: '45',
                run_attempt: 1,
              },
            ]
          : [],
    });
  });
  await page.goto('/content/page');
  await page.getByText('Páginas públicas', { exact: true }).click();
  const panel = page.getByRole('region', { name: 'Disponibilidad de páginas públicas' });
  await expect(panel.getByRole('button', { name: /Ocultar.*Inicio|Ocultar.*Carta/ })).toHaveCount(
    0,
  );
  await panel.getByRole('button', { name: 'Ocultar Historia y chef' }).click();
  await resolveConfirmation(page, false);
  expect(mutations).toEqual([]);
  await panel.getByRole('button', { name: 'Ocultar Historia y chef' }).click();
  await resolveConfirmation(page, true);
  await expect(panel.getByText('Configurada para ocultarse')).toBeVisible();
  await expect(panel.getByText('Web actualizada')).toBeVisible();
  await panel.getByRole('button', { name: 'Mostrar Historia y chef' }).click();
  await resolveConfirmation(page, true);
  await expect(panel.getByText('Configurada para mostrarse')).toBeVisible();
  await expect(panel.getByText('Web actualizada')).toBeVisible();
  expect(mutations).toEqual([false, true]);
});

test('el propietario descarga un QR personalizado y escaneable en PNG y SVG en móvil', async ({
  page,
}) => {
  await mockedWorkspace(page);
  await page.setViewportSize({ width: 360, height: 780 });
  const fixture = (await readFile('tests/fixtures/restaurant-logo.png')).toString('base64');
  let png: string | null = fixture;
  let logoError = false;
  let requests = 0;
  await page.route(`https://${project}.supabase.co/functions/v1/content`, async (route) => {
    const input = route.request().postDataJSON();
    if (input.action !== 'menu_qr_logo') return route.fallback();
    expect(input).toEqual({ action: 'menu_qr_logo', restaurantId });
    requests++;
    return logoError
      ? route.fulfill({ status: 502, json: { error: 'Asset no disponible' } })
      : route.fulfill({ json: { png } });
  });
  let blockedBrowserRequests = 0;
  await page.route('https://cdn.sanity.io/**', (route) => {
    blockedBrowserRequests++;
    return route.fulfill({ status: 403, body: 'CORS Origin not allowed' });
  });
  let confirmedUrl: string | null = 'https://restaurant.example.org/published/';
  await page.route('**/rest/v1/rpc/restaurant_web_summary', (route) =>
    route.fulfill({
      json: confirmedUrl ? { url: confirmedUrl, confirmedAt: '2026-12-10T10:00:00Z' } : null,
    }),
  );
  await page.goto('/content/dish');
  const qr = page.getByRole('region', { name: 'Código QR de la carta' });
  await expect(qr.getByRole('img')).toBeVisible();
  expect(await qr.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  async function decodeQr(url: string) {
    for (const format of ['PNG', 'SVG']) {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        qr.getByText('Descargar ' + format).click(),
      ]);
      const mime = format === 'SVG' ? 'image/svg+xml' : 'image/png';
      expect(download.suggestedFilename()).toBe('carta-test.' + format.toLowerCase());
      const bytes = await readFile((await download.path())!);
      if (format === 'SVG') {
        expect(bytes.toString()).toContain('data:image/png;base64,' + fixture);
      } else {
        expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      }
      const raster = await page.evaluate(
        async ({ mime, base64 }) => {
          const uri = URL.createObjectURL(
            new Blob([Uint8Array.from(atob(base64), (value) => value.charCodeAt(0))], {
              type: mime,
            }),
          );
          try {
            const image = new Image();
            image.src = uri;
            await image.decode();
            const canvas = document.createElement('canvas');
            const size = formatSize(image.naturalWidth);
            canvas.width = canvas.height = size;
            const context = canvas.getContext('2d')!;
            context.fillStyle = '#fff';
            context.fillRect(0, 0, size, size);
            context.imageSmoothingEnabled = false;
            context.drawImage(image, 0, 0, size, size);
            return { size, rgba: Array.from(context.getImageData(0, 0, size, size).data) };
          } finally {
            URL.revokeObjectURL(uri);
          }
          function formatSize(width: number) {
            return width > 500 ? Math.floor(width / 2) : width < 100 ? width * 8 : width;
          }
        },
        { mime, base64: bytes.toString('base64') },
      );
      expect(
        raster.rgba.some(
          (red, i, data) => i % 4 === 0 && red === 50 && data[i + 1] === 86 && data[i + 2] === 73,
        ),
      ).toBe(true);
      expect(jsQR(new Uint8ClampedArray(raster.rgba), raster.size, raster.size)?.data).toBe(url);
    }
  }
  await decodeQr('https://restaurant.example.org/published/carta/');
  await qr.getByRole('button', { name: 'Regenerar QR' }).click();
  await expect(qr.getByRole('img')).toBeVisible();
  await expect(qr.getByText('La dirección de la carta ha cambiado.')).toHaveCount(0);
  confirmedUrl = null;
  await qr.getByRole('button', { name: 'Regenerar QR' }).click();
  await expect(qr.getByText(/dirección pública verificada/)).toBeVisible();
  await expect(qr.getByRole('img')).toHaveCount(0);
  confirmedUrl = 'https://new.restaurant.example.org/';
  await page.evaluate((id) => {
    const channel = new BroadcastChannel('codecanario-website');
    channel.postMessage(id);
    channel.close();
  }, restaurantId);
  await expect(qr.getByRole('img')).toBeVisible();
  await expect(qr.getByText('La dirección de la carta ha cambiado.')).toBeVisible();
  await decodeQr('https://new.restaurant.example.org/carta/');

  expect(requests).toBeGreaterThan(0);
  expect(blockedBrowserRequests).toBe(0);
  await expect(qr.getByText('Usando logotipo genérico de CodeCanario.')).toHaveCount(0);

  png = null;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(qr.getByText('Usando logotipo genérico de CodeCanario.')).toBeVisible();

  logoError = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(qr.getByRole('alert')).toHaveText(/No se pudo preparar el QR/);
  await expect(qr.getByRole('button', { name: 'Descargar PNG' })).toBeDisabled();
});

test('la carta informa de que falta una URL pública y no ofrece descargas incompletas', async ({
  page,
}) => {
  await mockedWorkspace(page);
  await page.route('**/rest/v1/rpc/restaurant_web_summary', (route) =>
    route.fulfill({ json: null }),
  );
  await page.goto('/content/dish');
  const qr = page.getByRole('region', { name: 'Código QR de la carta' });
  await expect(
    qr.getByText('El QR estará disponible cuando la web tenga una dirección pública verificada.'),
  ).toBeVisible();
  await expect(qr.getByText('Descargar PNG')).toHaveCount(0);
});

test('un módulo obsoleto ofrece recarga voluntaria sin recargar la pestaña', async ({ page }) => {
  await mockedWorkspace(page);
  await page.route('**/src/features/content/ContentPages.tsx*', (route) => route.abort());
  let navigations = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++;
  });
  await page.goto('/content/dish');
  await expect(page.getByText('Esta sección necesita actualizarse')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recargar página' })).toBeVisible();
  expect(navigations).toBe(1);
});

test('orden global y horarios se editan, publican y restauran sin desbordamiento en móvil', async ({
  page,
}) => {
  await mockedWorkspace(page);
  const a = 'category-a';
  const b = 'category-b';
  const rows = [
    { id: a, title: 'Entrantes', visible: true },
    { id: b, title: 'Principales', visible: true },
  ];
  const initialHours = [{ _key: 'legacy', days: 'Lunes a viernes', time: '09:00-11:00' }];
  let order: string[] | null = [a, b];
  let draftOrder: string[] | null | undefined;
  let schedule: Record<string, unknown> = { hours: initialHours };
  let draftSchedule: Record<string, unknown> | undefined;
  let publishCount = 0;
  let draft = 0;
  await page.route(`https://${project}.supabase.co/functions/v1/content`, async (route) => {
    const input = route.request().postDataJSON();
    if (input.kind === 'category' && !input.scope) {
      await route.fulfill({
        json:
          input.action === 'list'
            ? rows.map((row) => ({ ...row, draft: false, published: true }))
            : {
                id: input.id,
                kind: 'category',
                publishedRev: 'c',
                draftRev: null,
                schedulingAvailable: true,
                document: { name: rows.find((row) => row.id === input.id)?.title, order: 1 },
              },
      });
      return;
    }
    const sorting = input.scope === 'menu-order';
    if (input.action === 'save') {
      ++draft;
      if (sorting) draftOrder = input.document.categoryOrder;
      else draftSchedule = { ...schedule, ...input.document };
    }
    if (input.action === 'publish') {
      ++publishCount;
      if (sorting) {
        order = draftOrder!;
        draftOrder = undefined;
      } else {
        schedule = draftSchedule!;
        draftSchedule = undefined;
      }
    }
    if (input.action === 'discard') {
      if (sorting) draftOrder = undefined;
      else draftSchedule = undefined;
    }
    const scopedDraft = sorting ? draftOrder !== undefined : Boolean(draftSchedule);
    const snapshot = {
      id: 'restaurant-settings',
      kind: 'settings',
      publishedRev: `p-${publishCount}`,
      draftRev: scopedDraft ? `d-${draft}` : null,
      scopedDraft,
      schedulingAvailable: true,
      scopeCategories: sorting ? rows : undefined,
      document: sorting
        ? { categoryOrder: draftOrder === undefined ? order : draftOrder }
        : (draftSchedule ?? schedule),
      publicationId: input.operationId,
    };
    await route.fulfill({
      json:
        input.action === 'discard'
          ? { discarded: true, id: snapshot.id, kind: snapshot.kind, snapshot }
          : snapshot,
    });
  });

  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto('/content/category');
  await expect(page.getByRole('link', { name: 'Ordenar categorías' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  await page.goto('/content/category/category-a');
  await page.getByRole('link', { name: 'Ordenar categorías' }).click();
  await page.getByRole('button', { name: 'Bajar Entrantes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.category-title').first()).toHaveText('Principales');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByRole('button', { name: 'Publicar', exact: true })).toBeEnabled();
  expect(order).toEqual([a, b]);
  await page.reload();
  const publish = page.getByRole('button', { name: 'Publicar', exact: true });
  await publish.click();
  const modal = page.getByRole('dialog', { name: '¿Publicar el borrador?' });
  await expect(modal.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(publish).toBeFocused();
  expect(publishCount).toBe(0);
  await publish.click();
  await modal.getByRole('button', { name: 'Publicar', exact: true }).click();
  await expect.poll(() => order).toEqual([b, a]);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.locator('.category-grip').last().dragTo(page.locator('.category-sort li').first());
  await expect(page.locator('.category-title').first()).toHaveText('Entrantes');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await publish.click();
  await resolveConfirmation(page, true);
  await expect.poll(() => order).toEqual([a, b]);
  await page.getByRole('button', { name: 'Restaurar orden heredado' }).click();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(publish).toBeEnabled();
  expect(order).toEqual([a, b]);
  await publish.click();
  await resolveConfirmation(page, true);
  await expect.poll(() => order).toBeNull();

  await page.goto('/content/settings/schedule');
  await expect(page.getByRole('button', { name: 'Convertir al editor visual' })).toBeVisible();
  await page.getByRole('button', { name: 'Convertir al editor visual' }).click();
  await page.getByRole('button', { name: 'Añadir grupo de días' }).click();
  const second = page.getByRole('group', { name: 'Grupo 2', exact: true });
  await expect(second.getByLabel('Apertura', { exact: false })).toHaveCount(0);
  const monday = second.getByRole('button', { name: 'Lunes', exact: true });
  await monday.click();
  await second.getByLabel('Apertura', { exact: false }).fill('10:00');
  await second.getByLabel('Cierre', { exact: false }).fill('12:00');
  await expect(page.getByText(/Se solapan los horarios/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled();
  await second.getByRole('button', { name: 'Sábado' }).click();
  await monday.click();
  await expect(page.getByText(/Se solapan los horarios/)).toHaveCount(0);
  await second.getByLabel('Apertura', { exact: false }).fill('22:00');
  await second.getByLabel('Cierre', { exact: false }).fill('02:00');
  await expect(second.getByText('Cierra al día siguiente.')).toBeVisible();
  await page.getByRole('button', { name: 'Mes siguiente' }).click();
  await page.locator('.schedule-calendar-days button').nth(1).click();
  await page.locator('.schedule-calendar-days button').nth(3).click();
  await expect(page.getByText('2 fechas seleccionadas.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Mensaje del aviso' }).fill('Cerrado por descanso');
  await expect(page.locator('.schedule-notice-preview')).toContainText('Cerrado por descanso');
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `width ${width}`,
    ).toBe(true);
  }
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await publish.click();
  await resolveConfirmation(page, true);
  await expect
    .poll(() => schedule)
    .toMatchObject({
      closures: { message: 'Cerrado por descanso' },
      hours: [{ weekdays: [1, 2, 3, 4, 5] }, { weekdays: [6] }],
    });
  await page.getByRole('textbox', { name: 'Mensaje del aviso' }).fill('Cambio que voy a descartar');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await page.getByRole('button', { name: 'Descartar borrador' }).click();
  await resolveConfirmation(page, true);
  await expect(page.getByRole('textbox', { name: 'Mensaje del aviso' })).toHaveValue(
    'Cerrado por descanso',
  );
  expect(publishCount).toBe(4);
});
