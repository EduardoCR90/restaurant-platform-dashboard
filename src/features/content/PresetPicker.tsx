import { useState } from 'react';
import {
  legacyPresetNames,
  presetCatalog,
  presetGroups,
  type PresetName,
} from '../../../shared/visual';

export function PresetOptions({ extended = true }: { extended?: boolean }) {
  return presetGroups.map((group) => (
    <optgroup key={group} label={group}>
      {(Object.keys(presetCatalog) as PresetName[])
        .filter((name) => presetCatalog[name].group === group)
        .map((name) => (
          <option
            key={name}
            value={name}
            disabled={!extended && !legacyPresetNames.some((legacy) => legacy === name)}
          >
            {presetCatalog[name].label}
          </option>
        ))}
    </optgroup>
  ));
}

export function PresetPreview({ preset }: { preset: PresetName }) {
  const [route, setRoute] = useState<'home' | 'menu'>('home');
  const current = presetCatalog[preset];
  return (
    <figure className="design-preview">
      <div className="design-preview-title">
        <span>
          {current.label} · {current.group}
        </span>
        <div role="group" aria-label="Pantalla del diseño">
          <button type="button" aria-pressed={route === 'home'} onClick={() => setRoute('home')}>
            Inicio
          </button>
          <button type="button" aria-pressed={route === 'menu'} onClick={() => setRoute('menu')}>
            Carta
          </button>
        </div>
      </div>
      <picture>
        <source
          media="(max-width: 520px)"
          srcSet={`/presets/${preset}-${route}-mobile.webp`}
          width="390"
          height="1000"
        />
        <img
          src={`/presets/${preset}-${route}.webp`}
          alt={`${route === 'home' ? 'Inicio' : 'Carta'} con el diseño ${current.label}`}
          width="1440"
          height="1000"
          loading="lazy"
          decoding="async"
        />
      </picture>
      <figcaption>{current.description}</figcaption>
    </figure>
  );
}

export function PresetPicker({
  value,
  onChange,
  extended,
}: {
  value?: PresetName;
  onChange: (value: PresetName) => void;
  extended: boolean;
}) {
  const [preview, setPreview] = useState<PresetName>(value ?? 'elegant');
  return (
    <div className="design-picker">
      <label>
        Dirección visual
        <select value={preview} onChange={(event) => setPreview(event.target.value as PresetName)}>
          <PresetOptions extended={extended} />
        </select>
      </label>
      <PresetPreview preset={preview} />
      <div className="design-picker-actions">
        <button type="button" disabled={preview === value} onClick={() => onChange(preview)}>
          Usar este diseño
        </button>
        <span aria-live="polite">
          {value
            ? `Diseño seleccionado · ${presetCatalog[value].label}`
            : 'Elige el diseño que quieres usar.'}
        </span>
      </div>
    </div>
  );
}
