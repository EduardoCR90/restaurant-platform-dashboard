import { PaletteEditor } from '../src/features/content/PaletteEditor';
import type { PaletteOverrides } from '../shared/visual';
import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect } from 'vitest';
import { ThemeEditor } from '../src/features/content/ThemeEditor';
import { BlockEditor } from '../src/features/content/BlockEditor';
import { HistoricalSections } from '../src/features/content/HistoricalSections';
import type { JsonRecord } from '../shared/content';
import { EditorialFeedbackProvider } from '../src/app/EditorialFeedback';
it('preset selection and customization do not materialize inherited defaults or mutate unrelated fields', async () => {
  function Editor() {
    const [value, setValue] = useState<unknown>({
      _type: 'restaurantTheme',
      paper: '#123456',
      future: 'keep',
    });
    return (
      <>
        <ThemeEditor value={value} onChange={setValue} />
        <output data-testid="value">{JSON.stringify(value)}</output>
      </>
    );
  }
  render(
    <EditorialFeedbackProvider>
      <Editor />
    </EditorialFeedbackProvider>,
  );
  await userEvent.selectOptions(screen.getByLabelText('Diseño base'), 'modern');
  await userEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }),
  );
  expect(JSON.parse(screen.getByTestId('value').textContent!).paper).toBe('#123456');
  await userEvent.selectOptions(screen.getByLabelText('Diseño base'), 'modern');
  await userEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Aplicar diseño' }),
  );
  expect(JSON.parse(screen.getByTestId('value').textContent!)).toEqual({
    _type: 'restaurantTheme',
    future: 'keep',
    preset: 'modern',
  });
  await userEvent.click(screen.getByText('Personalizar colores'));
  await userEvent.type(screen.getByLabelText('Valor de color: Acento'), '#335577');
  expect(JSON.parse(screen.getByTestId('value').textContent!).accent).toBe('#335577');
  expect(screen.getByLabelText('Vista previa orientativa del tema')).toBeInTheDocument();
});
it('blocks reorder, hide and remove only after confirmation, retaining keys and data', async () => {
  function Editor() {
    const [blocks, setBlocks] = useState<JsonRecord[]>([
      { _type: 'divider', _key: 'one', title: 'Uno' },
      { _type: 'divider', _key: 'two', title: 'Dos' },
    ]);
    return (
      <>
        <BlockEditor
          canEditBlocks
          value={blocks}
          onChange={setBlocks}
          options={{ category: [], dish: [] }}
        />
        <output data-testid="value">{JSON.stringify(blocks)}</output>
      </>
    );
  }
  render(
    <EditorialFeedbackProvider>
      <Editor />
    </EditorialFeedbackProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Ocultar bloque 1' }));
  let value = JSON.parse(screen.getByTestId('value').textContent!);
  expect(value[0]).toMatchObject({ _key: 'one', title: 'Uno', enabled: false });
  await userEvent.click(screen.getByRole('button', { name: 'Bajar bloque 1' }));
  value = JSON.parse(screen.getByTestId('value').textContent!);
  expect(value.map((b: JsonRecord) => b._key)).toEqual(['two', 'one']);
  await userEvent.click(screen.getByRole('button', { name: 'Quitar bloque 1' }));
  await userEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }),
  );
  expect(JSON.parse(screen.getByTestId('value').textContent!)).toHaveLength(2);
  await userEvent.click(screen.getByRole('button', { name: 'Quitar bloque 1' }));
  await userEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Quitar bloque' }),
  );
  expect(JSON.parse(screen.getByTestId('value').textContent!)[0]._key).toBe('one');
});
it('historical sections can be hidden without creating blocks or changing copy', async () => {
  function Editor() {
    const [document, setDocument] = useState<JsonRecord>({
      slug: { current: 'inicio' },
      title: 'Original',
      blocks: [],
      composition: { hero: { caption: 'Original caption' } },
    });
    return (
      <>
        <HistoricalSections document={document} onChange={setDocument} />
        <output data-testid="value">{JSON.stringify(document)}</output>
      </>
    );
  }
  render(<Editor />);
  await userEvent.click(screen.getByLabelText('Platos destacados'));
  const value = JSON.parse(screen.getByTestId('value').textContent!);
  expect(value.composition.sections.featured).toBe(false);
  expect(value.composition.hero.caption).toBe('Original caption');
  expect(value.blocks).toEqual([]);
});
it('legacy server editor does not offer unsupported hide or variant controls', () => {
  render(
    <BlockEditor
      visualEnabled={false}
      value={[{ _type: 'divider', _key: 'one' }]}
      onChange={() => {}}
      options={{ category: [], dish: [] }}
    />,
  );
  expect(screen.queryByRole('button', { name: 'Ocultar bloque 1' })).not.toBeInTheDocument();
});

it('older Edge response retains content and order while structure controls are unavailable', () => {
  render(
    <BlockEditor
      value={[{ _type: 'divider', _key: 'one', variant: 'compact', spacing: 'large' }]}
      onChange={() => {}}
      options={{ category: [], dish: [] }}
    />,
  );
  expect(screen.getByRole('button', { name: 'Ocultar bloque 1' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Presentación')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Espacio')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Añadir bloque' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Quitar bloque 1' })).not.toBeInTheDocument();
});

it('edita colores independientes y restablece una selección o la paleta completa', async () => {
  function Editor() {
    const [colors, setColors] = useState<PaletteOverrides>({});
    return (
      <>
        <PaletteEditor theme={{ preset: 'modern' }} value={colors} onChange={setColors} />
        <output data-testid="palette-value">{JSON.stringify(colors)}</output>
      </>
    );
  }
  render(<Editor />);
  await userEvent.click(screen.getByText('Personalización de colores', { exact: true }));
  await userEvent.click(screen.getByText('Colores avanzados', { exact: true }));
  await userEvent.click(screen.getByRole('button', { name: 'Con foco' }));
  expect(screen.getByLabelText('Vista previa de la paleta cromática')).toHaveAttribute(
    'data-color-state',
    'focus',
  );
  const background = screen.getByLabelText('Valor de color: Fondo general');
  const appearance = screen.getByLabelText('Valor de color: Texto principal');
  expect(background).toHaveAttribute('placeholder', '#fafafa');
  await userEvent.type(background, '#112233');
  await userEvent.type(appearance, '#223344');
  expect(screen.getByTestId('palette-value')).toHaveTextContent('"text":"#223344"');
  await userEvent.click(screen.getByRole('button', { name: 'Restablecer Fondo general' }));
  expect(background).toHaveValue('');
  expect(appearance).toHaveValue('#223344');
  await userEvent.click(screen.getByRole('button', { name: 'Usar la paleta del diseño' }));
  expect(screen.getByTestId('palette-value')).toHaveTextContent('{}');
});
