import { StatusBanner } from '../../components/StatusBanner';
import { designBlockFields } from '../../../shared/editorial-permissions';
import { blockNames, type JsonRecord } from '../../../shared/content';
import { FormFields, move, type ReferenceOptions, asRecord } from './Fields';
import { blockFields } from './fields';
import { componentCatalog } from './componentCatalog';
import { ComponentGuideButton, ComponentLibrary } from './ComponentLibrary';
export function BlockEditor({
  value,
  onChange,
  options,
  historical = false,
  visualEnabled = true,
  manageDesign = false,
}: {
  historical?: boolean;
  visualEnabled?: boolean;
  manageDesign?: boolean;
  value: unknown;
  onChange: (blocks: JsonRecord[]) => void;
  options: ReferenceOptions;
}) {
  const blocks = Array.isArray(value) ? value.map(asRecord) : [];
  return (
    <section className="block-editor">
      <p className="eyebrow">Composición de página</p>
      <h2>Bloques de contenido</h2>
      <p className="muted">
        Una lista vacía conserva la composición predefinida, si existe. Los bloques con variante
        propia la conservan; selecciona Heredar para usar el preset.
      </p>
      {blocks.map((block, i) => {
        const name = block._type as (typeof blockNames)[number];
        return (
          <details className="block-panel" key={String(block._key)} open>
            <summary>
              {i + 1}. {String(block.title || componentCatalog[name]?.label || name)}{' '}
              {block.enabled === false && '· Oculto'}
            </summary>
            <div className="array-tools">
              {componentCatalog[name] && <ComponentGuideButton type={name} />}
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
              {manageDesign && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        `¿Quitar este bloque de la composición? Se conservarán sus imágenes.${historical && blocks.length === 1 ? ' La lista vacía recuperará la composición predefinida.' : ''}`,
                      )
                    )
                      onChange(blocks.filter((_, n) => n !== i));
                  }}
                >
                  Quitar bloque {i + 1}
                </button>
              )}
            </div>
            {blockFields[name] ? (
              <FormFields
                path={['blocks', i]}
                definitions={[
                  ...blockFields[name].filter(
                    (field) =>
                      manageDesign ||
                      !designBlockFields.includes(field.name as (typeof designBlockFields)[number]),
                  ),
                  ...(manageDesign && componentCatalog[name].variantOptions.length
                    ? [
                        {
                          name: 'variant',
                          label: 'Presentación',
                          type: 'select',
                          options: visualEnabled
                            ? componentCatalog[name].variantOptions
                            : ['editorial', 'compact'],
                          optionLabels: componentCatalog[name].labels,
                          allowInherit: true,
                        } as const,
                      ]
                    : []),
                  ...(manageDesign && componentCatalog[name].alignment
                    ? [
                        {
                          name: 'alignment',
                          label: 'Alineación',
                          type: 'select',
                          options: ['left', 'center'],
                          optionLabels: { left: 'Izquierda', center: 'Centro' },
                        } as const,
                      ]
                    : []),
                ]}
                value={block}
                onChange={(next) => onChange(blocks.map((old, n) => (n === i ? next : old)))}
                options={options}
              />
            ) : (
              <StatusBanner
                tone="pending"
                title="Bloque desconocido. No se eliminará automáticamente."
              />
            )}
          </details>
        );
      })}
      {manageDesign && (
        <ComponentLibrary
          add={(type) => {
            if (
              historical &&
              !blocks.length &&
              !window.confirm(
                'Añadir bloques sustituye la composición predefinida al publicar. ¿Continuar?',
              )
            )
              return;
            onChange([
              ...blocks,
              {
                _key: crypto.randomUUID(),
                _type: type,
                ...(visualEnabled ? { enabled: true } : { variant: 'editorial' }),
                alignment: 'left',
                ...(type === 'divider' ? { spacing: 'medium', line: true } : {}),
              },
            ]);
          }}
        />
      )}
    </section>
  );
}
