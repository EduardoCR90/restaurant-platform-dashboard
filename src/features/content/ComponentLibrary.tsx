import { useId, useRef, useState } from 'react';
import { blockNames, type Block } from '../../../shared/content';
import { componentCatalog, libraryImage } from './componentCatalog';
import type { Field } from './fields';
import { useRestaurant } from '../restaurants/RestaurantProvider';

type BlockType = Block['_type'];
function FieldGuide({ fields }: { fields: Field[] }) {
  return (
    <ul>
      {fields.map((field) => (
        <li key={field.name}>
          <strong>{field.label}</strong> · {field.required ? 'Obligatorio' : 'Opcional'}
          {field.options?.length
            ? ` · ${field.options.map((option) => field.optionLabels?.[option] ?? option).join(', ')}`
            : ''}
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
      <p>
        {component.description} {component.advice}
      </p>
      <h3>Variantes y ejemplos</h3>
      {component.variantOptions.length > 0 && (
        <p>
          Presentación:{' '}
          {component.variantOptions.map((option) => component.labels[option] ?? option).join(', ')}.
          Si se deja en «Heredar», se usa el valor del preset cuando está configurado.
        </p>
      )}
      {component.alignment && <p>Alineación del texto: izquierda o centro.</p>}
      <div className="component-examples">
        {(component.variants ?? [[type, component.label]]).map(([key, label]) => (
          <figure key={key}>
            <img src={libraryImage(key)} loading="lazy" alt={`${component.label} · ${label}`} />
            <figcaption>{label}</figcaption>
          </figure>
        ))}
      </div>
      <h3>Configuración</h3>
      <FieldGuide fields={component.fields} />
      {component.defaults && <p>{component.defaults}</p>}
      <p>
        La visibilidad controla si aparece en la web. El diseño y la estructura se editan con
        permisos de Super Admin.
      </p>
    </div>
  );
}

export function ComponentGuideButton({ type }: { type: BlockType }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>
        Ver documentación<span className="sr-only"> de {componentCatalog[type].label}</span>
      </button>
      <dialog aria-labelledby={title} className="component-doc-dialog" ref={dialog}>
        <button type="button" onClick={() => dialog.current?.close()}>
          Cerrar documentación
        </button>
        <h2 id={title}>{componentCatalog[type].label}</h2>
        <ComponentGuide type={type} />
      </dialog>
    </>
  );
}

export function ComponentLibrary({ add }: { add: (type: BlockType) => void }) {
  const [query, setQuery] = useState('');
  const matching = blockNames.filter((type) =>
    componentCatalog[type].label
      .toLocaleLowerCase('es')
      .includes(query.trim().toLocaleLowerCase('es')),
  );
  return (
    <details className="component-library">
      <summary>Biblioteca de componentes</summary>
      <label>
        Buscar componentes
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {!matching.length && <p>No hay componentes que coincidan con tu búsqueda.</p>}
      <ul className="component-grid">
        {matching.map((type) => {
          const item = componentCatalog[type];
          return (
            <li key={type}>
              <img alt="" src={libraryImage(type)} width="570" height="320" loading="lazy" />
              <span className="muted">{item.category}</span>
              <h3>{item.label}</h3>
              <p>{item.description}</p>
              <button type="button" onClick={() => add(type)}>
                Añadir {item.label}
              </button>
              <ComponentGuideButton type={type} />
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
        blockNames.map((type) => (
          <details className="block-panel" key={type}>
            <summary>{componentCatalog[type].label}</summary>
            <ComponentGuide type={type} />
          </details>
        ))
      ) : (
        <p>Necesitas acceso a la gestión editorial de un restaurante activo.</p>
      )}
    </section>
  );
}
