import { expect, it } from 'vitest';
import { toEditor, toPortable } from '../src/features/content/blog-portable-text';
import { validateContent } from '../shared/content';
import { localizableFields } from '../shared/localization';

const body = [
  {
    _type: 'block',
    _key: 'heading',
    style: 'h2',
    markDefs: [],
    children: [{ _type: 'span', _key: 'titleSpan', text: 'Título', marks: [] }],
  },
  {
    _type: 'block',
    _key: 'item',
    style: 'normal',
    listItem: 'bullet',
    children: [
      {
        _type: 'span',
        _key: 'span-a',
        text: 'Con formato',
        marks: ['strong', 'link-a', 'underline', 'strike-through'],
      },
    ],
    markDefs: [{ _type: 'link', _key: 'link-a', href: '/carta/' }],
  },
  {
    _type: 'block',
    _key: 'nested',
    style: 'normal',
    listItem: 'number',
    level: 2,
    markDefs: [],
    children: [{ _type: 'span', _key: 'span-b', text: 'Dos\nlíneas', marks: ['em'] }],
  },
];

it('preserves translated paths, structural keys and inline link/format across editor roundtrip', () => {
  const text = toPortable(toEditor(body), body);
  expect(text).toEqual(body);
  expect(localizableFields({ body: text }, 'post')).toEqual(localizableFields({ body }, 'post'));
});

it('accepts empty drafts and validates publication with derived route and SEO', () => {
  expect(validateContent('post', { title: 'Borrador', body: [] }, 'draft')).toMatchObject({
    title: 'Borrador',
    body: [],
  });
  const data = {
    title: 'Cocina atlántica',
    excerpt: 'Nuestro resumen',
    publishedAt: '2026-12-18',
    body,
    image: {
      _type: 'editorialImage',
      asset: { _type: 'reference', _ref: 'image-sampleaa-800x600-jpg' },
      alt: 'Portada del blog',
    },
  };
  expect(validateContent('post', data)).toMatchObject({
    slug: { current: 'cocina-atlantica' },
    seo: { title: data.title, description: data.excerpt },
  });
  const explicit = {
    ...data,
    slug: { current: 'anterior' },
    seo: { title: 'Título guardado', description: 'Descripción guardada' },
  };
  expect(validateContent('post', explicit)).toMatchObject({
    slug: explicit.slug,
    seo: explicit.seo,
  });
  expect(() => validateContent('post', { ...data, body: [] })).toThrow();
});
