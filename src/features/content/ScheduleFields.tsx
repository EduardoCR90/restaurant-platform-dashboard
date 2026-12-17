import { useState } from 'react';
import {
  closureSettings,
  dayNames,
  defaultClosureMessage,
  readLegacyHours,
  week,
  type OpeningHours,
  type Period,
} from '../../../shared/scheduling';

export type Closures = ReturnType<typeof closureSettings.parse>;
const dateKey = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
const newPeriod = () => ({ start: '', end: '' });
const initials = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export function ScheduleFields({
  hours,
  closures,
  conflict,
  onHours,
  onClosures,
}: {
  hours: OpeningHours[];
  closures: Closures;
  conflict?: string;
  onHours: (value: OpeningHours[]) => void;
  onClosures: (value: Closures) => void;
}) {
  const update = (index: number, row: OpeningHours) =>
    onHours(hours.map((item, i) => (i === index ? row : item)));
  return (
    <>
      <fieldset className="editor-group">
        <legend>Horario de apertura</legend>
        <p>
          Selecciona los días que tienen el mismo horario. Añade un tramo por cada apertura del día.
        </p>
        <div aria-live="polite">{conflict && <p className="error">{conflict}</p>}</div>
        <div className="schedule-groups">
          {hours.map((row, index) => {
            const periods = row.periods;
            const weekdays = row.weekdays;
            const label = `Grupo ${index + 1}`;
            const legacy =
              !weekdays || !periods ? readLegacyHours(row.days ?? '', row.time ?? '') : undefined;
            function updatePeriod(position: number, fields: Partial<Period>) {
              update(index, {
                ...row,
                weekdays: weekdays!,
                periods: periods!.map((period, i) =>
                  i === position ? { ...period, ...fields } : period,
                ),
              });
            }
            return (
              <fieldset className="schedule-group" key={row._key ?? index}>
                <legend>{label}</legend>
                {weekdays && periods ? (
                  <>
                    <div
                      className="schedule-week"
                      role="group"
                      aria-label={`Días del ${label.toLowerCase()}`}
                    >
                      {week.map((day) => (
                        <button
                          key={day}
                          type="button"
                          aria-label={dayNames[day - 1]}
                          aria-pressed={weekdays.includes(day)}
                          onClick={() =>
                            update(index, {
                              ...row,
                              weekdays: weekdays.includes(day)
                                ? weekdays.filter((value) => value !== day)
                                : [...weekdays, day],
                              periods,
                            })
                          }
                        >
                          {initials[day - 1]}
                        </button>
                      ))}
                    </div>
                    {weekdays.length > 0 && (
                      <>
                        {periods.map((period, position) => (
                          <div key={position} className="schedule-period">
                            <label>
                              Apertura <span className="sr-only">del tramo {position + 1}</span>
                              <input
                                type="time"
                                value={period.start}
                                onChange={(event) =>
                                  updatePeriod(position, { start: event.target.value })
                                }
                              />
                            </label>
                            <label>
                              Cierre <span className="sr-only">del tramo {position + 1}</span>
                              <input
                                type="time"
                                value={period.end}
                                onChange={(event) =>
                                  updatePeriod(position, { end: event.target.value })
                                }
                              />
                            </label>
                            {period.start && period.end && period.end < period.start && (
                              <span className="muted">Cierra al día siguiente.</span>
                            )}
                            {periods.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  update(index, {
                                    ...row,
                                    weekdays,
                                    periods: periods.filter((_, i) => i !== position),
                                  })
                                }
                              >
                                Quitar tramo {position + 1}
                              </button>
                            )}
                          </div>
                        ))}
                        {periods.length < 6 && (
                          <button
                            type="button"
                            onClick={() =>
                              update(index, {
                                ...row,
                                weekdays,
                                periods: [...periods, newPeriod()],
                              })
                            }
                          >
                            Añadir tramo
                          </button>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <p className="muted">
                      Horario guardado como texto. Puedes conservarlo o pasarlo al editor visual.
                    </p>
                    <label>
                      Días{' '}
                      <input
                        value={row.days}
                        onChange={(event) => update(index, { ...row, days: event.target.value })}
                      />
                    </label>
                    <label>
                      Horario{' '}
                      <input
                        value={row.time}
                        onChange={(event) => update(index, { ...row, time: event.target.value })}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        update(index, {
                          ...row,
                          ...(legacy ?? { weekdays: [], periods: [newPeriod()] }),
                        })
                      }
                    >
                      {legacy ? 'Convertir al editor visual' : 'Configurar días y tramos'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="schedule-remove"
                  onClick={() => onHours(hours.filter((_, i) => i !== index))}
                >
                  Quitar grupo {index + 1}
                </button>
              </fieldset>
            );
          })}
        </div>
        {hours.length < 50 && (
          <button
            type="button"
            onClick={() =>
              onHours([
                ...hours,
                {
                  _key: crypto.randomUUID(),
                  _type: 'openingHours',
                  weekdays: [],
                  periods: [newPeriod()],
                },
              ])
            }
          >
            Añadir grupo de días
          </button>
        )}
      </fieldset>
      <ClosureCalendar value={closures} onChange={onClosures} />
    </>
  );
}

function ClosureCalendar({
  value,
  onChange,
}: {
  value: Closures;
  onChange: (value: Closures) => void;
}) {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const monthLabel = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' }).format(
    month,
  );
  const dayFormat = new Intl.DateTimeFormat('es', { dateStyle: 'full' });
  const selected = new Set(value.dates);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const offset = (month.getDay() + 6) % 7;
  const moveMonth = (amount: number) =>
    setMonth(new Date(month.getFullYear(), month.getMonth() + amount, 1));
  function toggle(date: string) {
    if (selected.has(date)) selected.delete(date);
    else selected.add(date);
    onChange({ ...value, dates: [...selected].sort() });
  }
  return (
    <fieldset className="editor-group">
      <legend>Cierres especiales</legend>
      <p>
        Selecciona los días que cerrarás. La web mostrará el aviso durante esas fechas según la hora
        local del restaurante.
      </p>
      <div className="schedule-calendar">
        <div className="schedule-calendar-heading">
          <button type="button" aria-label="Mes anterior" onClick={() => moveMonth(-1)}>
            ‹
          </button>
          <strong aria-live="polite">{monthLabel}</strong>
          <button type="button" aria-label="Mes siguiente" onClick={() => moveMonth(1)}>
            ›
          </button>
        </div>
        <div className="schedule-calendar-days" role="group" aria-label={monthLabel}>
          {initials.map((letter) => (
            <span key={letter} aria-hidden="true">
              {letter}
            </span>
          ))}
          {Array.from({ length: offset }, (_, i) => (
            <span key={`pad-${i}`} aria-hidden="true" />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const date = new Date(month.getFullYear(), month.getMonth(), i + 1);
            const key = dateKey(date);
            return (
              <button
                type="button"
                key={key}
                aria-label={dayFormat.format(date)}
                aria-pressed={selected.has(key)}
                disabled={!selected.has(key) && selected.size >= 366}
                onClick={() => toggle(key)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>
      <p role="status">
        {selected.size === 1 ? '1 fecha seleccionada.' : `${selected.size} fechas seleccionadas.`}
      </p>
      {selected.size > 0 && (
        <details>
          <summary>Ver fechas seleccionadas</summary>
          <ul className="schedule-dates">
            {value.dates.map((date) => (
              <li key={date}>
                <span>{dayFormat.format(new Date(`${date}T12:00:00`))}</span>
                <button
                  type="button"
                  onClick={() => toggle(date)}
                  aria-label={`Quitar ${dayFormat.format(new Date(`${date}T12:00:00`))}`}
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <label>
        Zona horaria del restaurante
        <input
          value={value.timeZone}
          list="restaurant-time-zones"
          onChange={(event) => onChange({ ...value, timeZone: event.target.value })}
        />
        <datalist id="restaurant-time-zones">
          <option value="Atlantic/Canary">Canarias</option>
          <option value="Europe/Madrid">España peninsular y Baleares</option>
        </datalist>
      </label>
      <label>
        Mensaje del aviso
        <input
          value={value.message ?? ''}
          maxLength={280}
          placeholder={defaultClosureMessage}
          onChange={(event) => onChange({ ...value, message: event.target.value })}
        />
      </label>
      <div className="schedule-notice-preview">
        <p className="muted">Vista previa del aviso</p>
        <p>{value.message?.trim() || defaultClosureMessage}</p>
      </div>
    </fieldset>
  );
}
