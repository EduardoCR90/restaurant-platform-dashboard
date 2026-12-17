import { useId, useState, type CSSProperties } from 'react';
import { suggestPalette } from '../../../shared/palette-suggestions';
import { useEditorialFeedback } from '../../app/EditorialFeedback';
import { StatusBanner } from '../../components/StatusBanner';
import {
  effectivePalette,
  paletteContrast,
  paletteFields,
  paletteKeys,
  paletteVariable,
  resolveVisualTheme,
  validPalette,
  type PaletteKey,
  type PaletteOverrides,
} from '../../../shared/visual';

const groups = [...new Set(paletteKeys.map((key) => paletteFields[key][0]))];

export function PaletteEditor({
  theme,
  value,
  onChange,
  expanded = false,
}: {
  theme: Record<string, unknown>;
  value: PaletteOverrides;
  onChange: (value: PaletteOverrides) => void;
  expanded?: boolean;
}) {
  const id = useId();
  const { confirm, toast } = useEditorialFeedback();
  const [undo, setUndo] = useState<{ previous: PaletteOverrides; applied: PaletteOverrides }>();
  async function applySuggestions() {
    const next = suggestPalette(theme, value);
    const changed = paletteKeys.filter((key) => next[key] !== value[key]);
    if (!changed.length) {
      toast('Ajusta uno de los fondos para encontrar una combinación con contraste suficiente.');
      return;
    }
    if (
      await confirm({
        title: '¿Aplicar sugerencias de contraste?',
        description: changed.map((key) => `${paletteFields[key][1]}: ${next[key]}`).join(' · '),
        action: 'Aplicar sugerencias',
      })
    ) {
      setUndo({ previous: value, applied: next });
      onChange(next);
    }
  }
  const base = resolveVisualTheme({ ...theme, colors: {} });
  const defaults = effectivePalette(base);
  const resolved = resolveVisualTheme({ ...theme, colors: validPalette(value) });
  const colors = effectivePalette(resolved);
  const custom = validPalette(value);
  const warnings = paletteContrast(resolved);
  const invalid = paletteKeys.filter((key) => value[key] && !custom[key]);
  const style = Object.fromEntries(
    paletteKeys.map((key) => [paletteVariable(key), colors[key]]),
  ) as CSSProperties;
  function set(key: PaletteKey, next: string) {
    const changed = { ...value };
    if (next === '') delete changed[key];
    else changed[key] = next;
    onChange(changed);
  }

  const controls = (
    <>
      <p>Deja un campo vacío para heredar su color. Los cambios se aplican al publicar la web.</p>
      <figure
        className="palette-preview"
        style={style}
        aria-label="Vista previa de la paleta cromática"
      >
        <div className="palette-preview-nav">
          <strong>Tu restaurante</strong>
          <span>Inicio · Carta</span>
        </div>
        <div className="palette-preview-body">
          <div>
            <strong>Una mesa para compartir</strong>
            <p>Un menú de temporada junto al mar.</p>
            <span className="palette-preview-link">Descubre la carta</span>
          </div>
          <div className="palette-preview-card">Menú de temporada</div>
          <div className="palette-preview-actions">
            <span>Reservar mesa</span>
            <span>Más información</span>
          </div>
        </div>
        <figcaption className="palette-preview-footer">Contacto y horarios</figcaption>
      </figure>
      <button type="button" disabled={!Object.keys(value).length} onClick={() => onChange({})}>
        Restablecer toda la paleta
      </button>
      {invalid.length > 0 && (
        <StatusBanner
          tone="error"
          title="Hay colores con un formato incompleto."
          description="Escribe seis dígitos hexadecimales precedidos por # o borra el campo para heredar."
        />
      )}
      <details className="palette-contrast">
        <summary>
          {warnings.length
            ? `Contraste · ${warnings.length} combinaciones para revisar`
            : 'Contraste · combinaciones comprobadas'}
        </summary>
        <p>
          Comprobación WCAG AA local. Los avisos incluyen los colores heredados. Puedes revisar las
          sugerencias antes de decidir.
        </p>
        {warnings.length > 0 && (
          <ul>
            {warnings.map(({ label, foreground, background, minimum, ratio, candidates }) => (
              <li key={label}>
                <strong>{label}</strong> · {colors[foreground]} sobre {colors[background]} ofrece{' '}
                {ratio.toFixed(2)}:1. Usa al menos {minimum}:1.
                {candidates.length > 0 && (
                  <>
                    {' '}
                    Prueba {candidates.join(' o ')} en «{paletteFields[foreground][1]}».
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {warnings.length > 0 && invalid.length === 0 && (
          <button type="button" onClick={() => void applySuggestions()}>
            Aplicar sugerencias
          </button>
        )}
        {undo && JSON.stringify(undo.applied) === JSON.stringify(value) && (
          <button
            type="button"
            onClick={() => {
              onChange(undo.previous);
              setUndo(undefined);
            }}
          >
            Deshacer sugerencias
          </button>
        )}
      </details>
      {groups.map((group) => (
        <fieldset className="palette-group" key={group}>
          <legend>{group}</legend>
          {paletteKeys
            .filter((key) => paletteFields[key][0] === group)
            .map((key) => {
              const [, label, help] = paletteFields[key];
              const description = `${id}-${key}-help`;
              return (
                <div className="palette-entry" key={key}>
                  <div>
                    <strong>{label}</strong>
                    <p id={description}>
                      {help} Predeterminado: {defaults[key]}.
                    </p>
                  </div>
                  <div className="palette-inputs">
                    <input
                      aria-label={`Selector de color: ${label}`}
                      type="color"
                      value={custom[key] ?? defaults[key]}
                      onChange={(event) => set(key, event.target.value)}
                    />
                    <input
                      aria-label={`Valor de color: ${label}`}
                      aria-describedby={description}
                      aria-invalid={invalid.includes(key) || undefined}
                      value={value[key] ?? ''}
                      placeholder={defaults[key]}
                      pattern="#[0-9a-fA-F]{6}"
                      maxLength={7}
                      spellCheck={false}
                      onChange={(event) => set(key, event.target.value.trim())}
                    />
                    <button
                      type="button"
                      aria-label={`Restablecer ${label}`}
                      disabled={!value[key]}
                      onClick={() => set(key, '')}
                    >
                      Restablecer
                    </button>
                  </div>
                </div>
              );
            })}
        </fieldset>
      ))}
    </>
  );
  return expanded ? (
    <div className="palette-editor">{controls}</div>
  ) : (
    <details className="palette-editor">
      <summary>Personalización de colores</summary>
      {controls}
    </details>
  );
}
