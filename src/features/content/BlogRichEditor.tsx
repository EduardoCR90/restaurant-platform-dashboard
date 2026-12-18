import { useEffect, useRef, useState, type FormEvent } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { Extension, Mark } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import UniqueID from '@tiptap/extension-unique-id';
import { validLink } from '../../../shared/content';
import { toEditor, toPortable } from './blog-portable-text';

const PortableSpan = Mark.create({
  name: 'portableSpan',
  addAttributes() {
    return { key: { default: null }, extras: { default: [] } };
  },
  renderHTML: () => ['span', 0],
});
const PortableLink = Extension.create({
  name: 'portableLink',
  addGlobalAttributes() {
    return [
      { types: ['link'], attributes: { portableKey: { default: null, rendered: false } } },
      {
        types: ['paragraph'],
        attributes: { portableListStyle: { default: null, rendered: false } },
      },
    ];
  },
});
const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: validLink },
  }),
  UniqueID.configure({ attributeName: 'portableKey', types: ['paragraph', 'heading'] }),
  PortableSpan,
  PortableLink,
];

export function BlogRichEditor({
  value,
  onChange,
  label,
  disabled,
}: {
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
  disabled: boolean;
}) {
  const change = useRef(onChange);
  const last = useRef(value);
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [linkError, setLinkError] = useState('');
  const editor = useEditor({
    extensions,
    content: toEditor(value),
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-labelledby': label,
        'aria-multiline': 'true',
        'aria-required': 'true',
      },
    },
    onUpdate({ editor }) {
      const next = toPortable(editor.getJSON(), last.current);
      last.current = next;
      change.current(next);
    },
  });
  useEffect(() => {
    change.current = onChange;
  }, [onChange]);
  useEffect(() => {
    if (!editor || value === last.current) return;
    if (JSON.stringify(value) !== JSON.stringify(last.current))
      editor.commands.setContent(toEditor(value), { emitUpdate: false });
    last.current = value;
  }, [editor, value]);
  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);
  const state = useEditorState({
    editor,
    selector: ({ editor }) =>
      editor
        ? {
            empty: editor.state.selection.empty,
            bold: editor.isActive('bold'),
            italic: editor.isActive('italic'),
            underline: editor.isActive('underline'),
            strike: editor.isActive('strike'),
            h2: editor.isActive('heading', { level: 2 }),
            h3: editor.isActive('heading', { level: 3 }),
            bulletList: editor.isActive('bulletList'),
            orderedList: editor.isActive('orderedList'),
            link: editor.isActive('link'),
            undo: editor.can().undo(),
            redo: editor.can().redo(),
          }
        : null,
  });
  if (!editor || !state) return null;
  function changeLink(event: FormEvent, active: Editor) {
    event.preventDefault();
    const href = url.trim();
    if (!href || !validLink(href) || href.length > 2000) {
      setLinkError('Introduce una URL HTTPS o una ruta interna que empiece por /.');
      return;
    }
    active.chain().focus().setLink({ href }).run();
    setLinkOpen(false);
  }
  return (
    <div className="blog-rich">
      <div className="blog-toolbar" role="group" aria-label="Formato del texto">
        <button
          type="button"
          aria-label="Negrita"
          aria-pressed={state.bold}
          disabled={state.empty}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <strong>N</strong>
        </button>
        <button
          type="button"
          aria-label="Cursiva"
          aria-pressed={state.italic}
          disabled={state.empty}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <em>C</em>
        </button>
        <button
          type="button"
          aria-label="Subrayado"
          aria-pressed={state.underline}
          disabled={state.empty}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <u>S</u>
        </button>
        <button
          type="button"
          aria-label="Tachado"
          aria-pressed={state.strike}
          disabled={state.empty}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          <s>T</s>
        </button>
        <button
          type="button"
          aria-label="Título"
          aria-pressed={state.h2}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          H2
        </button>
        <button
          type="button"
          aria-label="Subtítulo"
          aria-pressed={state.h3}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        >
          H3
        </button>
        <button
          type="button"
          aria-label="Lista de viñetas"
          aria-pressed={state.bulletList}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          • ☰
        </button>
        <button
          type="button"
          aria-label="Lista numerada"
          aria-pressed={state.orderedList}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          1. ☰
        </button>
        <button
          type="button"
          aria-label="Enlace"
          aria-expanded={linkOpen}
          disabled={state.empty}
          onMouseDown={retainSelection}
          onClick={() => {
            setUrl(editor.getAttributes('link').href ?? '');
            setLinkError('');
            setLinkOpen(!linkOpen);
          }}
        >
          Enlace
        </button>
        <button
          type="button"
          aria-label="Deshacer"
          disabled={!state.undo}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().undo().run()}
        >
          ↶
        </button>
        <button
          type="button"
          aria-label="Rehacer"
          disabled={!state.redo}
          onMouseDown={retainSelection}
          onClick={() => editor.chain().focus().redo().run()}
        >
          ↷
        </button>
      </div>
      {linkOpen && (
        <div
          className="blog-link-tools"
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              changeLink(event, editor);
            }
            if (event.key === 'Escape') {
              setLinkOpen(false);
              editor.commands.focus();
            }
          }}
        >
          <label>
            Dirección del enlace
            <input
              type="text"
              inputMode="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              aria-invalid={Boolean(linkError)}
            />
          </label>
          <button type="button" onClick={(event) => changeLink(event, editor)}>
            Aplicar enlace
          </button>
          {state.link && (
            <button
              type="button"
              onClick={() => {
                editor.chain().focus().unsetLink().run();
                setLinkOpen(false);
              }}
            >
              Quitar enlace
            </button>
          )}
          {linkError && (
            <p className="editorial-field-error" role="alert">
              {linkError}
            </p>
          )}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
function retainSelection(event: { preventDefault(): void }) {
  event.preventDefault();
}
