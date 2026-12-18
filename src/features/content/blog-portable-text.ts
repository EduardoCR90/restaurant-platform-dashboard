import type { JSONContent } from '@tiptap/react';

type Annotation = { _type: 'link'; _key: string; href: string };
type Span = { _type: 'span'; _key?: string; text: string; marks: string[] };
type Block = {
  _type: 'block';
  _key?: string;
  style: 'normal' | 'h2' | 'h3' | 'blockquote';
  listItem?: 'bullet' | 'number';
  level?: number;
  children: Span[];
  markDefs: Annotation[];
};

const decorators = {
  strong: 'bold',
  em: 'italic',
  underline: 'underline',
  'strike-through': 'strike',
  strike: 'strike',
} as const;

export function toEditor(value: unknown): JSONContent {
  const blocks = Array.isArray(value) ? (value as Block[]) : [];
  const content: JSONContent[] = [];
  const levels: { list: JSONContent; lastItem: JSONContent }[] = [];
  for (const block of blocks) {
    const paragraph: JSONContent = {
      type: block.style === 'h2' || block.style === 'h3' ? 'heading' : 'paragraph',
      attrs: { portableKey: block._key ?? null, level: block.style === 'h3' ? 3 : 2 },
      content: [],
    };
    for (const span of block.children ?? []) {
      const extras: string[] = [];
      const marks = (span.marks ?? []).flatMap((name): NonNullable<JSONContent['marks']> => {
        const annotation = (block.markDefs ?? []).find((item) => item._key === name);
        const type = Object.hasOwn(decorators, name)
          ? decorators[name as keyof typeof decorators]
          : undefined;
        if (annotation)
          return [{ type: 'link', attrs: { href: annotation.href, portableKey: annotation._key } }];
        if (type) return [{ type }];
        extras.push(name);
        return [];
      });
      if (span._key || extras.length)
        marks.push({ type: 'portableSpan', attrs: { key: span._key, extras } });
      for (const [index, text] of span.text.split('\n').entries()) {
        if (index) paragraph.content!.push({ type: 'hardBreak', marks });
        if (text) paragraph.content!.push({ type: 'text', text, marks });
      }
    }
    if (!block.listItem) {
      levels.length = 0;
      content.push(
        block.style === 'blockquote' ? { type: 'blockquote', content: [paragraph] } : paragraph,
      );
      continue;
    }
    const depth = Math.min(Math.max(1, block.level ?? 1), levels.length + 1);
    const type = block.listItem === 'number' ? 'orderedList' : 'bulletList';
    levels.length = Math.min(levels.length, depth);
    paragraph.type = 'paragraph';
    paragraph.attrs!.portableListStyle = block.style;
    const item = { type: 'listItem', content: [paragraph] };
    const previous = levels[depth - 1];
    if (previous?.list.type === type) {
      previous.list.content!.push(item);
      previous.lastItem = item;
    } else {
      const list = { type, content: [item] };
      const target = levels[depth - 2]?.lastItem.content ?? content;
      target.push(list);
      levels[depth - 1] = { list, lastItem: item };
    }
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

export function toPortable(value: JSONContent, previous: unknown): Block[] {
  const original = new Map(
    (Array.isArray(previous) ? (previous as Block[]) : []).map((block) => [block._key, block]),
  );
  const blocks: Block[] = [];
  const usedBlocks = new Set<string>();
  function visit(node: JSONContent, listItem?: Block['listItem'], depth = 0, quote = false) {
    if (node.type !== 'paragraph' && node.type !== 'heading') {
      const list =
        node.type === 'orderedList' ? 'number' : node.type === 'bulletList' ? 'bullet' : undefined;
      for (const child of node.content ?? [])
        visit(child, list ?? listItem, depth + Number(!!list), quote || node.type === 'blockquote');
      return;
    }
    let key: string = node.attrs?.portableKey || crypto.randomUUID();
    if (usedBlocks.has(key)) key = crypto.randomUUID();
    usedBlocks.add(key);
    const before = original.get(key);
    const markDefs: Annotation[] = [];
    const spans: Span[] = [];
    for (const part of node.content ?? []) {
      const metadata = part.marks?.find(({ type }) => type === 'portableSpan')?.attrs;
      const marks: string[] = [];
      for (const { type, attrs } of part.marks ?? []) {
        if (type === 'link' && typeof attrs?.href === 'string') {
          let definition = markDefs.find(
            (def) => def.href === attrs.href && def._key === attrs.portableKey,
          );
          if (!attrs.portableKey) definition = markDefs.find((def) => def.href === attrs.href);
          if (!definition) {
            const previousKey =
              attrs.portableKey ?? before?.markDefs.find((def) => def.href === attrs.href)?._key;
            const candidate =
              previousKey && !markDefs.some((def) => def._key === previousKey)
                ? previousKey
                : key.slice(0, 100) + '-link-' + markDefs.length;
            definition = { _type: 'link', _key: candidate, href: attrs.href };
            markDefs.push(definition);
          }
          marks.push(definition._key);
        } else if (type === 'bold') marks.push('strong');
        else if (type === 'italic') marks.push('em');
        else if (type === 'underline') marks.push('underline');
        else if (type === 'strike') marks.push('strike-through');
      }
      marks.push(...(metadata?.extras ?? []));
      const text = part.type === 'hardBreak' ? '\n' : (part.text ?? '');
      const last = spans.at(-1);
      if (
        last &&
        last._key === metadata?.key &&
        JSON.stringify(last.marks) === JSON.stringify(marks)
      )
        last.text += text;
      else spans.push({ _type: 'span', _key: metadata?.key, text, marks });
    }
    // A split must not attach a whole-span translation to one shorter fragment.
    const originals = before?.children ?? [];
    const occurrences = new Map<string, number>();
    for (const { _key } of spans) {
      if (_key) occurrences.set(_key, (occurrences.get(_key) ?? 0) + 1);
    }
    const reserved = new Map(
      originals
        .filter((span) => span._key)
        .map((span) => [
          span._key!,
          spans.find((part) => part._key === span._key && part.text === span.text),
        ]),
    );
    const used = new Set<string>();
    const children = (spans.length ? spans : [{ _type: 'span' as const, text: '', marks: [] }]).map(
      (span, i) => {
        const old = span._key;
        const prior = originals[i];
        const candidate =
          old && (occurrences.get(old) === 1 || reserved.get(old) === span)
            ? old
            : prior?.text === span.text && !reserved.get(prior._key ?? '')
              ? prior._key
              : undefined;
        let id = candidate && !used.has(candidate) ? candidate : '';
        for (
          let suffix = 0;
          !id || (id !== candidate && (used.has(id) || reserved.has(id)));
          suffix++
        )
          id = key.slice(0, 100) + '-span-' + i + '-' + suffix;
        used.add(id);
        return { ...span, _key: id };
      },
    );
    const inheritedStyle = node.attrs?.portableListStyle;
    const style: Block['style'] =
      listItem &&
      (inheritedStyle === 'h2' || inheritedStyle === 'h3' || inheritedStyle === 'blockquote')
        ? inheritedStyle
        : quote
          ? 'blockquote'
          : node.type === 'heading'
            ? node.attrs?.level === 3
              ? 'h3'
              : 'h2'
            : 'normal';
    blocks.push({
      _type: 'block',
      _key: key,
      style,
      ...(listItem ? { listItem, ...(depth > 1 || before?.level ? { level: depth } : {}) } : {}),
      children,
      markDefs,
    });
  }
  visit(value);
  return blocks;
}
