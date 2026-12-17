import { lazy, type ReactNode } from 'react';
import { StatusBanner } from '../components/StatusBanner';
import { useUnsavedChanges } from './UnsavedChanges';

function UpdateNotice() {
  const { confirmLeave } = useUnsavedChanges();
  return (
    <section>
      <StatusBanner
        tone="pending"
        title="Esta sección necesita actualizarse"
        description="Recarga la página cuando puedas. Los borradores guardados seguirán disponibles."
      />
      <button
        type="button"
        onClick={async () => {
          if (await confirmLeave()) window.location.reload();
        }}
      >
        Recargar página
      </button>
    </section>
  );
}

export function lazyScreen<Props extends object>(
  load: () => Promise<{ default: (props: Props) => ReactNode }>,
) {
  return lazy(async () => {
    try {
      return await load();
    } catch (reason) {
      if (
        !(reason instanceof Error) ||
        !/dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css/i.test(
          reason.message,
        )
      )
        throw reason;
      return { default: UpdateNotice };
    }
  });
}
