import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { blockNames, type Block } from '../../../shared/content';
import { componentCatalog, componentFields } from './componentCatalog';
import { ComponentPreview } from './ComponentPreview';
import type { Field } from './fields';
import { useRestaurant } from '../restaurants/RestaurantProvider';

type BlockType = Block['_type'];

const searchable = (text: string) =>
  text
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

function useCatalogSearch() {
  const [query, setQuery] = useState('');
  return {
    query,
    setQuery,
    matching: blockNames.filter((type) => {
      const { label, category } = componentCatalog[type];
      return searchable(`${label} ${category}`).includes(searchable(query.trim()));
    }),
  };
}

function CatalogSearch({ query, setQuery }: { query: string; setQuery: (query: string) => void }) {
  return (
    <label className="component-search">
      Buscar componentes
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
    </label>
  );
}

function FieldGuide({ fields }: { fields: Field[] }) {
  return (
    <ul className="guide-fields">
      {fields.map((field) => (
        <li key={field.name}>
          <strong>{field.label}</strong> · {field.required ? 'Obligatorio' : 'Opcional'}
          {field.required && field.type === 'array' && ' · Añade al menos un elemento.'}
          {field.options?.length
            ? ` · ${field.options.map((option) => field.optionLabels?.[option] ?? option).join(', ')}`
            : ''}
          {field.allowInherit && ' o Heredar.'}
          {field.type === 'link' && ' · Texto y destino HTTPS o ruta interna.'}
          {field.type === 'image' && ' · JPEG, PNG o WebP hasta 8 MiB. Incluye texto alternativo.'}
          {field.fields && <FieldGuide fields={field.fields} />}
        </li>
      ))}
    </ul>
  );
}

function ComponentGuide({ type }: { type: BlockType }) {
  const component = componentCatalog[type];
  return (
    <div className="component-guide">
      <section>
        <h3>Cuándo usarlo</h3>
        <p>{component.description}</p>
        <p>
          <strong>Ejemplo</strong> · {component.sample}
        </p>
      </section>
      <section>
        <h3>{component.examples ? 'Ejemplos de presentación' : 'Vista de ejemplo'}</h3>
        <div className="component-examples">
          {(component.examples ?? [[type, component.label]]).map(([key, label]) => (
            <figure key={key}>
              <ComponentPreview
                type={type}
                variant={key}
                description={`${component.label}: ${label}. ${component.sample}`}
              />
              <figcaption>{label}</figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section>
        <h3>Qué puedes configurar</h3>
        <FieldGuide fields={componentFields(type)} />
        {component.variantOptions.length > 0 && (
          <p>
            Con «Heredar», este bloque usa la presentación configurada para él en el diseño del
            restaurante.
          </p>
        )}
        {component.defaults && <p>{component.defaults}</p>}
      </section>
      <section>
        <h3>En móvil y al publicar</h3>
        <p>
          {component.mobile} {component.advice}
        </p>
        <p>
          Guardar borrador conserva los cambios en el editor. Los bloques visibles aparecen en la
          web después de publicar y completar la actualización.
        </p>
      </section>
    </div>
  );
}

function DocumentationDialog({
  trigger,
  triggerLabel,
  title,
  children,
}: {
  trigger: ReactNode;
  triggerLabel?: string;
  title: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const heading = useId();
  return (
    <>
      <button
        type="button"
        ref={opener}
        aria-haspopup="dialog"
        aria-label={triggerLabel}
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        {trigger}
      </button>
      <dialog
        aria-labelledby={heading}
        className="component-doc-dialog"
        ref={dialog}
        onClose={() => {
          setOpen(false);
          opener.current?.focus();
        }}
      >
        <header className="component-doc-header">
          <h2 id={heading}>{title}</h2>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Cerrar documentación"
          >
            Cerrar
          </button>
        </header>
        {open && children}
      </dialog>
    </>
  );
}

export function ComponentGuideButton({ type }: { type: BlockType }) {
  return (
    <DocumentationDialog
      title={componentCatalog[type].label}
      trigger="Ver documentación"
      triggerLabel={`Ver documentación de ${componentCatalog[type].label}`}
    >
      <ComponentGuide type={type} />
    </DocumentationDialog>
  );
}

function GlobalDocumentation() {
  const search = useCatalogSearch();
  return (
    <div className="global-component-guide">
      <CatalogSearch {...search} />
      {!search.matching.length && (
        <p role="status">No hay componentes que coincidan con tu búsqueda.</p>
      )}
      {search.matching.map((type) => (
        <details className="component-doc-entry" key={type}>
          <summary>{componentCatalog[type].label}</summary>
          <ComponentGuide type={type} />
        </details>
      ))}
    </div>
  );
}

export function ComponentDocsBanner() {
  return (
    <aside className="component-doc-banner">
      <div>
        <h3>¿Quieres aprender a personalizar los componentes de tu web?</h3>
        <p>
          Descubre las opciones de diseño, contenido y configuración disponibles para cada
          componente.
        </p>
      </div>
      <DocumentationDialog
        title="Documentación de componentes"
        trigger="Ver documentación de componentes"
      >
        <GlobalDocumentation />
      </DocumentationDialog>
    </aside>
  );
}

export function ComponentLibrary({
  add,
  library,
  atLimit,
  feedback,
}: {
  add: (type: BlockType) => void;
  library: RefObject<HTMLDetailsElement | null>;
  atLimit: boolean;
  feedback: string;
}) {
  const search = useCatalogSearch();
  return (
    <details className="component-library" ref={library}>
      <summary>Biblioteca de componentes</summary>
      <CatalogSearch {...search} />
      {atLimit && (
        <p>Esta página ha alcanzado el límite de 100 bloques. Quita uno antes de añadir otro.</p>
      )}
      <p className={feedback ? 'component-library-feedback' : 'sr-only'} role="status">
        {feedback}
      </p>
      {!search.matching.length && (
        <p role="status">No hay componentes que coincidan con tu búsqueda.</p>
      )}
      <ul className="component-grid">
        {search.matching.map((type) => {
          const item = componentCatalog[type];
          return (
            <li key={type}>
              <ComponentPreview type={type} />
              <div className="component-card-copy">
                <span className="muted">{item.category}</span>
                <h3>{item.label}</h3>
                <p>{item.description}</p>
              </div>
              <div className="component-card-actions">
                <button
                  type="button"
                  disabled={atLimit}
                  onClick={() => add(type)}
                  aria-label={`Añadir ${item.label}`}
                >
                  Añadir
                </button>
                <ComponentGuideButton type={type} />
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function ComponentDocumentation() {
  const { contentAllowed } = useRestaurant();
  return (
    <section>
      <h1>Documentación de componentes</h1>
      {contentAllowed ? (
        <GlobalDocumentation />
      ) : (
        <p>Necesitas acceso a la gestión editorial de un restaurante activo.</p>
      )}
    </section>
  );
}
