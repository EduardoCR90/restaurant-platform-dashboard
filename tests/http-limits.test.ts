import { expect, it } from 'vitest';
import { limitedJson } from '../supabase/functions/_shared/http';

it('rechaza temprano una longitud declarada superior al límite del endpoint', async () => {
  const request = new Request('https://example.test', {
    method: 'POST',
    headers: { 'Content-Length': '100' },
    body: '{"a":1}',
  });
  await expect(limitedJson(request, 7)).rejects.toMatchObject({ status: 413 });
  expect(request.bodyUsed).toBe(false);
});

it('aplica el límite según los bytes recibidos aunque la longitud declarada sea menor', async () => {
  await expect(
    limitedJson(
      new Request('https://example.test', {
        method: 'POST',
        headers: { 'Content-Length': '1' },
        body: '{"name":"Café"}',
      }),
      15,
    ),
  ).rejects.toMatchObject({ status: 413 });
  await expect(
    limitedJson(new Request('https://example.test', { method: 'POST', body: '{"a":1}' }), 7),
  ).resolves.toEqual({ a: 1 });
});
