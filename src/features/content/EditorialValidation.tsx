import { createContext, useContext, useId, useRef, useEffect, type ReactNode } from 'react';
import { ZodError } from 'zod';

type Path = readonly (string | number)[];
export type FieldIssue = { path: Path; message: string };

export const EditorialIssues = createContext<readonly FieldIssue[]>([]);

export function fieldIssues(error: unknown): FieldIssue[] {
  return error instanceof ZodError
    ? error.issues.map(({ path, code, message }) => ({
        path: path.filter((part): part is string | number => typeof part !== 'symbol'),
        message:
          code === 'too_small' || (code === 'invalid_type' && /undefined/.test(message))
            ? 'Completa este campo antes de publicar.'
            : /^[A-Z].*(invalid|expected|format)/i.test(message)
              ? 'Revisa el valor de este campo.'
              : message,
      }))
    : [];
}

export function EditorialField({
  path,
  nested,
  children,
}: {
  path: Path;
  nested?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const issues = useContext(EditorialIssues).filter(
    (issue) =>
      (nested || issue.path.length === path.length) &&
      path.every((part, index) => part === issue.path[index]),
  );
  const wrapper = useRef<HTMLDivElement>(null);
  const failed = issues.length > 0;
  useEffect(() => {
    if (!failed) return;
    const input =
      wrapper.current?.querySelector<HTMLElement>('[contenteditable=true]') ??
      wrapper.current?.querySelector<HTMLElement>(
        'input:not([type=hidden]):not([aria-hidden=true]),textarea,select,button',
      );
    if (!input) return;
    const before = input.getAttribute('aria-describedby');
    input.setAttribute('aria-describedby', [before, id].filter(Boolean).join(' '));
    input.setAttribute('aria-invalid', 'true');
    return () => {
      if (before) input.setAttribute('aria-describedby', before);
      else input.removeAttribute('aria-describedby');
      input.removeAttribute('aria-invalid');
    };
  }, [failed, id]);
  return (
    <div
      ref={wrapper}
      data-editorial-error={issues.length ? '' : undefined}
      aria-describedby={issues.length ? id : undefined}
    >
      {children}
      {issues.length > 0 && (
        <p className="editorial-field-error" id={id}>
          {issues[0].message}
        </p>
      )}
    </div>
  );
}

export function revealFirstEditorialError() {
  requestAnimationFrame(() => {
    const field = [...document.querySelectorAll<HTMLElement>('[data-editorial-error]')].find(
      (item) => !item.closest('[hidden]'),
    );
    if (!field) return;
    let parent = field.parentElement;
    while (parent) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
      parent = parent.parentElement;
    }
    const input =
      field.querySelector<HTMLElement>('[contenteditable=true]') ??
      field.querySelector<HTMLElement>(
        'input:not([type=hidden]):not([aria-hidden=true]),textarea,select,button',
      );
    if (input) input.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'nearest' });
  });
}
