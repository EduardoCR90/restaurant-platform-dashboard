const defaultDelays = [500, 1500, 3500] as const;
export type ProvisioningSleep = (ms: number) => Promise<void>;
const sleep: ProvisioningSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function retryAfterMs(value: string | null, now = Date.now()) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

export async function provisioningBackoff<T>(
  action: () => Promise<T>,
  retryDelay: (error: unknown) => number | null,
  wait: ProvisioningSleep = sleep,
  delays: readonly number[] = defaultDelays,
  budget = 12_000,
): Promise<T> {
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      const providerDelay = retryDelay(error);
      const backoff = delays[attempt];
      if (providerDelay === null || backoff === undefined) throw error;
      const delay = Math.max(backoff, providerDelay);
      if (Date.now() - started + delay > budget) throw error;
      await wait(delay);
    }
  }
}

export function isTemporaryProvisioningDatabaseError(error: unknown, status?: number) {
  if (status === 0 || (status !== undefined && status >= 500)) return true;
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
  return (
    typeof code === 'string' &&
    /^(?:PGRST00[0-3]|08[A-Z0-9]{3}|53[A-Z0-9]{3}|57P0[123]|40003)$/.test(code)
  );
}
