import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

type Confirmation = { title: string; description?: string; action?: string };
type Feedback = {
  confirm: (request: Confirmation) => Promise<boolean>;
  toast: (message: string) => void;
};
const Context = createContext<Feedback>({ confirm: async () => false, toast: () => undefined });
export const useEditorialFeedback = () => useContext(Context);

export function EditorialFeedbackProvider({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const pending = useRef<{ resolve: (value: boolean) => void; previous: HTMLElement | null }>(null);
  const [request, setRequest] = useState<Confirmation>();
  const [message, setMessage] = useState('');
  const timeout = useRef<number | undefined>(undefined);

  const toast = useCallback((next: string) => {
    window.clearTimeout(timeout.current);
    setMessage(next);
    timeout.current = window.setTimeout(() => setMessage(''), 4500);
  }, []);

  const confirm = useCallback((next: Confirmation) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      pending.current = { resolve, previous: document.activeElement as HTMLElement | null };
      setRequest(next);
    });
  }, []);

  const settle = (accepted: boolean) => {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    dialog.current?.close();
    setRequest(undefined);
    current.previous?.focus();
    current.resolve(accepted);
  };

  useEffect(() => {
    if (request && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      cancel.current?.focus();
    }
  }, [request]);
  useEffect(() => () => window.clearTimeout(timeout.current), []);

  return (
    <Context.Provider value={{ confirm, toast }}>
      {children}
      <dialog
        ref={dialog}
        className="editorial-confirm"
        aria-labelledby="editorial-confirm-title"
        aria-describedby={request?.description ? 'editorial-confirm-description' : undefined}
        onCancel={(event) => {
          event.preventDefault();
          settle(false);
        }}
      >
        {request && (
          <>
            <h2 id="editorial-confirm-title">{request.title}</h2>
            {request.description && <p id="editorial-confirm-description">{request.description}</p>}
            <div className="editorial-confirm-actions">
              <button type="button" ref={cancel} onClick={() => settle(false)}>
                Cancelar
              </button>
              <button className="primary" type="button" onClick={() => settle(true)}>
                {request.action ?? 'Continuar'}
              </button>
            </div>
          </>
        )}
      </dialog>
      <div className="editorial-toast" role="log" aria-live="polite" aria-atomic="true">
        {message}
      </div>
    </Context.Provider>
  );
}
