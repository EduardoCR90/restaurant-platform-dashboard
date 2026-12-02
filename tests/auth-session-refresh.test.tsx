import { act, render, screen, waitFor } from '@testing-library/react';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../src/features/auth/AuthProvider';
import { supabase } from '../src/services/platform';

const { subscribe } = vi.hoisted(() => ({ subscribe: vi.fn() }));
vi.mock('../src/services/platform', () => ({
  configurationError: null,
  supabase: {
    auth: { getSession: vi.fn(), getUser: vi.fn(), onAuthStateChange: subscribe },
  },
  loadProfile: vi.fn(async (id: string) => ({ id, display_name: 'Propietaria', status: 'active' })),
}));
vi.mock('../src/features/auth/emailLink', () => ({
  hasEmailLinkAttempt: () => false,
  finishEmailLink: async () => ({ status: 'none', type: null, message: null }),
}));

function ProtectedEditor() {
  const { loading, profile, error } = useAuth();
  if (loading) return <p>Comprobando acceso</p>;
  if (!profile) return <p>{error}</p>;
  return <input aria-label="Historia" defaultValue="Contenido sin guardar" />;
}

it('conserva el editor durante la renovación y cierra el acceso si la sesión deja de ser válida', async () => {
  const session = { access_token: 'fixture', user: { id: 'editor' } } as Session;
  let emit!: (event: AuthChangeEvent, next: Session) => void;
  subscribe.mockImplementation((callback) => {
    emit = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session }, error: null });
  vi.mocked(supabase.auth.getUser).mockResolvedValue({ data: { user: session.user }, error: null });

  render(
    <AuthProvider>
      <ProtectedEditor />
    </AuthProvider>,
  );
  const editor = await screen.findByRole('textbox', { name: 'Historia' });
  let verify!: (result: Awaited<ReturnType<typeof supabase.auth.getUser>>) => void;
  vi.mocked(supabase.auth.getUser).mockReturnValueOnce(
    new Promise((resolve) => (verify = resolve)),
  );
  const renewed = { ...session, access_token: 'renewed-fixture' };
  await act(async () => emit('TOKEN_REFRESHED', renewed));
  expect(supabase.auth.getUser).toHaveBeenLastCalledWith(renewed.access_token);
  expect(screen.getByRole('textbox', { name: 'Historia' })).toBe(editor);

  await act(async () =>
    verify({ data: { user: { ...session.user, id: 'different-user' } }, error: null }),
  );
  await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
  expect(screen.getByText(/No se pudo verificar tu sesión/)).toBeInTheDocument();
});
