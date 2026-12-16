import { useEffect, useRef, useState } from 'react';
import { prepareLogo } from './logo-file';

export function LogoPicker({
  value,
  onChange,
  current,
  required = false,
  disabled = false,
  onBusy,
}: {
  value: Blob | null;
  onChange: (value: Blob | null) => void;
  current?: string | null;
  required?: boolean;
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
}) {
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selection = useRef(0);

  useEffect(() => {
    if (!value) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  return (
    <div className="restaurant-logo-picker">
      <img
        src={preview || current || '/codecanario.svg'}
        alt="Vista previa del logotipo"
        width="100"
        height="76"
      />
      <label>
        Logotipo del restaurante{required && ' (obligatorio)'}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={disabled || busy}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            const id = ++selection.current;
            setError('');
            setBusy(true);
            onBusy?.(true);
            try {
              const logo = await prepareLogo(file);
              if (id === selection.current) onChange(logo);
            } catch (reason) {
              if (id === selection.current)
                setError(reason instanceof Error ? reason.message : 'No se pudo abrir la imagen.');
            } finally {
              if (id === selection.current) {
                setBusy(false);
                onBusy?.(false);
              }
            }
          }}
        />
      </label>
      <small>
        PNG, JPEG o WebP. Hasta 4 MiB. De 64 a 2048 píxeles por lado. Se conserva la transparencia.
      </small>
      {value && (
        <button type="button" disabled={disabled || busy} onClick={() => onChange(null)}>
          Cancelar selección
        </button>
      )}
      {busy && <p role="status">Preparando el logotipo…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
