import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('portable visual contract matches the immutable template release', async () => {
  const root = new URL('../', import.meta.url);
  const lock = JSON.parse(await readFile(new URL('visual-contract.lock.json', root), 'utf8'));
  assert.equal(lock.repository, 'EduardoCR90/restaurant-astro-template');
  assert.equal(lock.version, '0.12.1');
  assert.match(lock.commit, /^[a-f0-9]{40}$/);
  assert.equal(lock.source, 'src/types/visual.ts');
  assert.equal(lock.file, 'shared/visual.ts');
  const source = await readFile(new URL(lock.file, root));
  assert.equal(
    createHash('sha256').update(source).digest('hex'),
    lock.sha256,
    'Do not edit this distribution independently: update the canonical template and its release manifest together.',
  );
});

test('the playground uses the portable color controls from the registered release', async () => {
  const root = new URL('../', import.meta.url);
  const lock = JSON.parse(await readFile(new URL('visual-contract.lock.json', root), 'utf8'));
  const registered = JSON.parse(
    await readFile(new URL('ops/template-releases.json', root), 'utf8'),
  );
  const controls = lock.controlStyles;
  const release = registered.find((item) => item.version === controls.version);
  assert.equal(controls.commit, release?.source_commit);
  assert.equal(controls.source, 'src/styles/color-controls.css');
  assert.equal(controls.file, 'shared/color-controls.css');
  const css = await readFile(new URL(controls.file, root));
  assert.equal(createHash('sha256').update(css).digest('hex'), controls.sha256);
});
