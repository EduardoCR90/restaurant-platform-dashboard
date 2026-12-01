import { describe, expect, it, vi } from 'vitest';
import {
  isTemporaryProvisioningDatabaseError,
  provisioningBackoff,
} from '../supabase/functions/_shared/provisioning-backoff';

describe('reconexión de aprovisionamiento', () => {
  it('limita el presupuesto de Retry-After sin enviar otro intento', async () => {
    const action = vi.fn(async () => {
      throw new Error('test');
    });
    const wait = vi.fn<(ms: number) => Promise<void>>(async () => {});
    await expect(provisioningBackoff(action, () => 60_000, wait)).rejects.toThrow('test');
    expect(action).toHaveBeenCalledOnce();
    expect(wait).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'PGRST002' }, 503, true],
    [{ code: '08006' }, 400, true],
    [{ code: '23505' }, 409, false],
    [{ code: '40001' }, 400, false],
    [{ code: '42501' }, 403, false],
  ])('clasifica %o con HTTP %i', (error, status, expected) => {
    expect(isTemporaryProvisioningDatabaseError(error, status)).toBe(expected);
  });
});
