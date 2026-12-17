import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { useEditorialFeedback } from './EditorialFeedback';
import { useBlocker } from 'react-router-dom';
type Guard = {
  setDirty: (value: boolean, source?: symbol) => void;
  confirmLeave: () => Promise<boolean>;
  beginOperation: () => () => void;
};
const noop: Guard = {
  setDirty: () => {},
  confirmLeave: async () => true,
  beginOperation: () => () => {},
};
const Context = createContext<Guard>(noop);
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const { confirm, toast } = useEditorialFeedback();
  const dirty = useRef(new Set<symbol>());
  const primary = useRef(Symbol());
  const operations = useRef(new Set<symbol>());
  const setDirty = useCallback((value: boolean, source = primary.current) => {
    if (value) dirty.current.add(source);
    else dirty.current.delete(source);
  }, []);
  const confirmLeave = useCallback(async () => {
    if (operations.current.size) {
      toast('Espera a que termine la operación antes de cambiar de sección.');
      return false;
    }
    return (
      !dirty.current.size ||
      confirm({
        title: '¿Salir sin guardar?',
        description: 'Los cambios locales se perderán. Los borradores guardados se conservarán.',
        action: 'Salir sin guardar',
      })
    );
  }, [confirm, toast]);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search) &&
      !!(dirty.current.size || operations.current.size),
  );
  const handled = useRef<typeof blocker | undefined>(undefined);
  useEffect(() => {
    if (blocker.state !== 'blocked' || handled.current === blocker) return;
    handled.current = blocker;
    void confirmLeave().then((allowed) => (allowed ? blocker.proceed() : blocker.reset()));
  }, [blocker, confirmLeave]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current.size || operations.current.size) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const beginOperation = useCallback(() => {
    const id = Symbol();
    operations.current.add(id);
    return () => {
      operations.current.delete(id);
    };
  }, []);
  const value = useMemo(
    () => ({ setDirty, confirmLeave, beginOperation }),
    [setDirty, confirmLeave, beginOperation],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useUnsavedChanges = () => useContext(Context);
