import { mkdtemp, mkdir, cp, symlink, writeFile, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';

const [templatePath, fixturePath] = process.argv.slice(2);
if (!templatePath || !fixturePath)
  throw Error('Usage: node scripts/capture-components.mjs TEMPLATE_CHECKOUT LOCAL_IMAGE');
const root = resolve(templatePath);
const work = await mkdtemp(join(root, '.test-work-catalog-'));
const output = resolve('public/component-library');
const run = promisify(execFile);
const samples = [
  ['hero', { title: 'Una mesa para compartir', subtitle: 'Cocina de temporada', variant: 'cover' }],
  [
    'hero-split',
    { title: 'Una mesa para compartir', subtitle: 'Cocina de temporada', variant: 'split' },
  ],
  [
    'richText',
    {
      title: 'A fuego lento',
      body: [
        {
          _type: 'block',
          style: 'normal',
          children: [
            {
              _type: 'span',
              text: 'Cocinamos con ingredientes frescos, respetando el ritmo de cada temporada.',
              marks: [],
            },
          ],
        },
      ],
    },
  ],
  [
    'imageText',
    {
      title: 'Producto de proximidad',
      body: 'Una cocina que empieza en el mercado y termina en una mesa compartida.',
      position: 'left',
    },
  ],
  [
    'imageText-right',
    {
      title: 'Producto de proximidad',
      body: 'Una cocina que empieza en el mercado y termina en una mesa compartida.',
      position: 'right',
    },
  ],
  ['galleryBlock', { title: 'Nuestra galería', variant: 'grid' }],
  ['galleryBlock-editorial', { title: 'Nuestra galería', variant: 'editorial' }],
  ['menuSection', { title: 'La carta', variant: 'editorial' }],
  ['menuSection-grid', { title: 'La carta', variant: 'grid' }],
  ['cards', { title: 'De la cocina a tu mesa', variant: 'grid' }],
  ['cta', { title: 'Ven a conocernos', description: 'En el centro de la ciudad.' }],
  [
    'cta-split',
    { title: 'Ven a conocernos', description: 'En el centro de la ciudad.', variant: 'split' },
  ],
  [
    'faq',
    {
      title: 'Preguntas frecuentes',
      items: [
        { question: '¿Dónde está el restaurante?', answer: 'Estamos junto al mercado.' },
        { question: '¿Hay opciones vegetarianas?', answer: 'Consulta la carta de temporada.' },
      ],
    },
  ],
  ['divider', { line: true, spacing: 'medium' }],
  ['notice', { title: 'Horario especial', text: 'Este domingo abrimos de 13:00 a 17:00.' }],
];
let server, browser;
try {
  await mkdir(output, { recursive: true });
  for (const file of ['src', 'example', 'astro.config.mjs', 'package.json', 'tsconfig.json'])
    await cp(join(root, file), join(work, file), { recursive: true });
  await symlink(join(root, 'node_modules'), join(work, 'node_modules'), 'dir');
  await writeFile(
    join(work, 'example/src/pages/catalogo.astro'),
    `---
import '../../../src/styles/global.css';
import BlockRenderer from '../../../src/components/blocks/BlockRenderer.astro';
import {demoContent} from '../../demo';
import {themeVariables} from '../../../src/types/restaurant';
const sample = {url:'https://fixture.example/photo.webp',alt:'Plato de ejemplo'};
const examples = ${JSON.stringify(samples)};
const menuExample = {...demoContent,dishes:demoContent.dishes.map(dish=>({...dish,image:sample}))};
const image = (name:string, config: Record<string,unknown>)=> {
 const _type=name.split('-')[0];
 return {...config,_type, ...(['hero','imageText','cta'].includes(_type) ? {image:sample} : {}),
  ...(_type==='galleryBlock'?{images:[sample,sample,sample]}:{}),
  ...(_type==='cards'?{items:[{title:'La cocina',image:sample},{title:'La carta',image:sample},{title:'La mesa',image:sample}]}:{}),
  ...(_type==='cta'?{cta:{label:'Conoce la casa',href:'/reservas/'}}:{})};
};
---
<html lang="es" style={themeVariables(demoContent.settings.theme)}><head><meta name="viewport" content="width=device-width, initial-scale=1" /></head><body>
{examples.map(([name,config])=><div data-preview={String(name)}><BlockRenderer blocks={[image(String(name),config as Record<string,unknown>)]} content={menuExample}/></div>)}
</body></html>`,
  );
  await run(process.execPath, [join(work, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: work,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SANITY_USE_MOCK: 'true' },
  });
  const { createServer } = await import('node:http');
  const { readFile } = await import('node:fs/promises');
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const body = await readFile(
        join(work, 'dist', path.endsWith('/') ? path + 'index.html' : path),
      );
      res.setHeader('content-type', path.endsWith('.css') ? 'text/css' : 'text/html');
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({
    viewport: { width: 980, height: 850 },
    reducedMotion: 'reduce',
  });
  await page.route('https://fixture.example/**', (route) =>
    route.fulfill({ path: resolve(fixturePath) }),
  );
  await page.goto(`http://127.0.0.1:${server.address().port}/catalogo/`);
  for (const [name] of samples) {
    const target = page.locator(`[data-preview="${name}"]`);
    await target.locator('img').evaluateAll(async (images) => {
      for (const image of images) {
        image.loading = 'eager';
        await image.decode();
      }
    });
    const file = join(work, 'shot.png');
    await target.screenshot({ path: file });
    await run('convert', [file, '-resize', '570x', '-quality', '77', join(output, name + '.webp')]);
    if (['hero', 'imageText', 'galleryBlock', 'menuSection'].includes(name)) {
      await page.setViewportSize({ width: 390, height: 800 });
      await target.screenshot({ path: file });
      await run('convert', [
        file,
        '-resize',
        '390x',
        '-quality',
        '77',
        join(output, name + '-mobile.webp'),
      ]);
      await page.setViewportSize({ width: 980, height: 850 });
    }
  }
  console.log(`Captured ${samples.length} actual Astro examples plus mobile layouts.`);
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(work, { recursive: true, force: true });
}
