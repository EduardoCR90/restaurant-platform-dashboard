import type { ReactNode } from 'react';
import { allergens } from '../../../shared/allergens';
import type { JsonRecord, Kind } from '../../../shared/content';
import { FormFields, type ReferenceOptions } from './Fields';
import type { Field } from './fields';

type Group = { label: string; fields: string[]; id?: string; collapsed?: boolean };
const groups: Partial<Record<Kind, Group[]>> = {
  dish: [
    { label: 'Información principal', fields: ['name', 'price', 'category', 'available'] },
    { label: 'Descripción y foto', fields: ['description', 'image'] },
    { label: 'Alérgenos', fields: ['allergens'] },
    {
      label: 'Opciones avanzadas',
      fields: ['tags', 'order', 'visible', 'featured'],
      collapsed: true,
    },
  ],
  category: [
    { label: 'Información principal', fields: ['name', 'note', 'visible'] },
    { label: 'Orden de la carta', fields: ['order'], collapsed: true },
  ],
  settings: [
    { label: 'Información pública', fields: ['name', 'tagline', 'concept'] },
    { label: 'Contacto', fields: ['email', 'phone', 'reservationUrl'] },
    { label: 'Dirección', fields: ['address'] },
    { label: 'Horario de apertura', id: 'horarios', fields: ['hours'] },
    { label: 'Enlaces y contenido de la web', fields: ['editorial'], collapsed: true },
    {
      label: 'Identidad visual y opciones avanzadas',
      fields: ['logo', 'theme', 'socialImage', 'isFictional', 'translationProtectedTerms'],
      collapsed: true,
    },
  ],
  page: [
    { label: 'Información principal', fields: ['title', 'eyebrow', 'intro', 'image'] },
    { label: 'Textos de la composición original', fields: ['composition'], collapsed: true },
    {
      label: 'URL, buscadores y navegación',
      fields: [
        'slug',
        'seo',
        'noindex',
        'status',
        'showInNavigation',
        'navigationLabel',
        'navigationOrder',
      ],
      collapsed: true,
    },
  ],
  story: [
    { label: 'Historia', fields: ['title', 'body'] },
    { label: 'Filosofía', fields: ['philosophy'] },
    { label: 'Foto', fields: ['image'] },
    { label: 'Equipo y chef', fields: ['chefName', 'chefBio'], collapsed: true },
  ],
  legal: [
    {
      label: 'Datos del negocio',
      fields: ['ownerName', 'taxId', 'fiscalAddress', 'email', 'registration', 'controller'],
    },
    { label: 'Herramientas que usa tu web', fields: ['services'] },
    { label: 'Documentos legales', fields: ['notice', 'privacy', 'cookies'] },
    { label: 'Revisión antes de publicar', fields: ['reviewed'] },
  ],
};

export function EditorialForm({
  kind,
  definitions,
  value,
  onChange,
  options,
  legalDraft,
}: {
  kind: Kind;
  definitions: Field[];
  value: JsonRecord;
  onChange: (value: JsonRecord) => void;
  options: ReferenceOptions;
  legalDraft?: ReactNode;
}) {
  const sections = groups[kind];
  if (!sections)
    return (
      <FormFields definitions={definitions} value={value} onChange={onChange} options={options} />
    );
  const assigned = new Set(sections.flatMap((group) => group.fields));
  const unassigned = definitions.filter((field) => !assigned.has(field.name));
  return (
    <>
      {sections.map((group) => {
        const fields = group.fields.flatMap((name) =>
          definitions.filter((field) => field.name === name),
        );
        if (!fields.length) return null;
        const body = (
          <>
            {group.label === 'Alérgenos' && (
              <>
                <p>
                  Selecciona los grupos oficiales identificados en el plato. Una selección vacía
                  indica que no se han especificado alérgenos.
                </p>
                <div className="allergen-options">
                  {Object.entries(allergens).map(([code, label]) => {
                    const choices = Array.isArray(value.allergenCodes) ? value.allergenCodes : [];
                    return (
                      <label className="check" key={code}>
                        <input
                          type="checkbox"
                          checked={choices.includes(code)}
                          onChange={(event) =>
                            onChange({
                              ...value,
                              allergenCodes: event.target.checked
                                ? [...choices, code]
                                : choices.filter((candidate) => candidate !== code),
                            })
                          }
                        />
                        {label}
                      </label>
                    );
                  })}
                </div>
                <p className="muted">
                  Usa el detalle libre para conservar notas o especificar ingredientes. Revisa ambos
                  apartados antes de publicar.
                </p>
              </>
            )}
            {group.label === 'Herramientas que usa tu web' && (
              <p>
                Incluye los servicios que realmente intervienen en esta web, con su finalidad y
                almacenamiento.
              </p>
            )}
            {group.label === 'Documentos legales' && legalDraft}
            <FormFields definitions={fields} value={value} onChange={onChange} options={options} />
          </>
        );
        return group.collapsed ? (
          <details className="editor-group" key={group.label}>
            <summary>{group.label}</summary>
            <div className="editor-group-body">{body}</div>
          </details>
        ) : (
          <fieldset id={group.id} className="editor-group" key={group.label}>
            <legend>{group.label}</legend>
            {body}
          </fieldset>
        );
      })}
      <FormFields definitions={unassigned} value={value} onChange={onChange} options={options} />
    </>
  );
}
