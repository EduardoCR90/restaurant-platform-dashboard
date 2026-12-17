import { useEditorialFeedback } from '../../app/EditorialFeedback';
import { useEffect, useId, useRef, useState } from 'react';
import { StatusBanner } from '../../components/StatusBanner';
import { blockNames, type JsonRecord } from '../../../shared/content';
import { FormFields, move, type ReferenceOptions, asRecord } from './Fields';
import { componentCatalog, componentFields } from './componentCatalog';
import { ComponentGuideButton, ComponentLibrary } from './ComponentLibrary';

type BlockType = (typeof blockNames)[number];

export function BlockEditor({
  value,
  onChange,
  options,
  historical = false,
  visualEnabled = true,
  canEditBlocks = false,
}: {
  historical?: boolean;
  visualEnabled?: boolean;
  canEditBlocks?: boolean;
  value: unknown;
  onChange: (blocks: JsonRecord[]) => void;
  options: ReferenceOptions;
}) {
  const { confirm } = useEditorialFeedback();
  const blocks = Array.isArray(value) ? value.map(asRecord) : [];
  const library = useRef<HTMLDetailsElement>(null);
  const addedBlock = useRef<HTMLElement>(null);
  const title = useId();
  const [lastAdded, setLastAdded] = useState<{ key: string; label: string }>();
  useEffect(() => {
    if (lastAdded) addedBlock.current?.focus();
  }, [lastAdded]);
  const openLibrary = () => {
    if (!library.current) return;
    library.current.open = true;
    library.current.querySelector<HTMLInputElement>('input')?.focus();
  };
  const add = async (type: BlockType) => {
    if (
      historical &&
      !blocks.length &&
      !(await confirm({
        title: '¿Añadir el primer componente?',
        description:
          'Al publicar, los nuevos bloques sustituirán las secciones originales de esta página. El contenido original se conservará. Para recuperarlo, quita todos los bloques y vuelve a publicar.',
        action: 'Añadir componente',
      }))
    )
      return;
    const key = crypto.randomUUID();
    onChange([
      ...blocks,
      {
        _key: key,
        _type: type,
        ...(visualEnabled ? { enabled: true } : { variant: 'editorial' }),
        ...(type === 'divider' ? { spacing: 'medium', line: true } : {}),
      },
    ]);
    setLastAdded({ key, label: componentCatalog[type].label });
  };

  return (
    <section className="block-editor" aria-labelledby={title}>
      <div className="block-editor-heading">
        <h2 id={title}>Bloques de contenido</h2>
        {(historical || blocks.length > 0) && (
          <span className="composition-label">
            {blocks.length ? 'Composición personalizada' : 'Composición original'}
          </span>
        )}
      </div>
      {!blocks.length && (
        <div className="block-editor-empty">
          <p>
            {historical
              ? 'La página utiliza sus secciones originales. Si añades bloques, solo sustituirán esas secciones cuando publiques. Puedes volver a la composición original quitando todos los bloques.'
              : 'Esta página todavía no tiene bloques. Abre la biblioteca para elegir el primer componente.'}
          </p>
          {canEditBlocks && (
            <button type="button" className="primary" onClick={openLibrary}>
              Añadir componente
            </button>
          )}
        </div>
      )}
      {historical && blocks.length > 0 && (
        <p className="muted">
          Las secciones originales siguen guardadas. Si quitas todos los bloques y publicas, se
          volverán a mostrar.
        </p>
      )}
      {blocks.map((block, i) => {
        const name = block._type as BlockType;
        const component = componentCatalog[name];
        return (
          <details className="block-panel" key={String(block._key)} open>
            <summary ref={block._key === lastAdded?.key ? addedBlock : undefined}>
              {i + 1}. {String(block.title || component?.label || name)}
              {block.enabled === false && <span className="block-visibility">Oculto</span>}
            </summary>
            <div className="array-tools">
              {component && <ComponentGuideButton type={name} />}
              {visualEnabled && (
                <button
                  type="button"
                  onClick={() =>
                    onChange(
                      blocks.map((old, n) =>
                        n === i ? { ...old, enabled: old.enabled === false } : old,
                      ),
                    )
                  }
                >
                  {block.enabled === false ? 'Mostrar' : 'Ocultar'} bloque {i + 1}
                </button>
              )}
              <button
                type="button"
                disabled={i === 0}
                onClick={() => onChange(move(blocks, i, -1))}
              >
                Subir bloque {i + 1}
              </button>
              <button
                type="button"
                disabled={i === blocks.length - 1}
                onClick={() => onChange(move(blocks, i, 1))}
              >
                Bajar bloque {i + 1}
              </button>
              {canEditBlocks && (
                <button
                  type="button"
                  onClick={async () => {
                    const restoreNote =
                      historical && blocks.length === 1
                        ? ' Al publicar se recuperará la composición original.'
                        : '';
                    if (
                      await confirm({
                        title: '¿Quitar este bloque?',
                        description: `Las imágenes seguirán disponibles.${restoreNote}`,
                        action: 'Quitar bloque',
                      })
                    )
                      onChange(blocks.filter((_, n) => n !== i));
                  }}
                >
                  Quitar bloque {i + 1}
                </button>
              )}
            </div>
            {component ? (
              <FormFields
                path={['blocks', i]}
                definitions={componentFields(name, canEditBlocks, visualEnabled)}
                value={block}
                onChange={(next) => onChange(blocks.map((old, n) => (n === i ? next : old)))}
                options={options}
              />
            ) : (
              <StatusBanner
                tone="pending"
                title="Bloque desconocido. Se conserva hasta que decidas quitarlo."
              />
            )}
          </details>
        );
      })}
      {canEditBlocks && (
        <ComponentLibrary
          add={add}
          library={library}
          atLimit={blocks.length >= 100}
          feedback={
            lastAdded && blocks.some((block) => block._key === lastAdded.key)
              ? `${lastAdded.label} se añadió al editor. Guarda el borrador cuando esté listo.`
              : ''
          }
        />
      )}
    </section>
  );
}
