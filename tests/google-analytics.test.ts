// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { fetchReport, googleAnalytics } from '../supabase/functions/_shared/google-analytics';

const row = (dimensions: string[], metrics: number[]) => ({
  dimensionValues: dimensions.map((value) => ({ value })),
  metricValues: metrics.map((value) => ({ value: String(value) })),
});
it('requests two bounded batches and preserves distinct visitor totals, actual page language and known events', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({
      reports: [
        { rows: [row(['current'], [120, 133, 170]), row(['previous'], [70, 80, 100])] },
        { rows: [row(['20261209'], [24, 31])] },
        { rows: [row(['España'], [93])] },
        { rows: [row(['mobile'], [80])] },
        { rows: [row(['Organic Social'], [20]), row(['Paid Social'], [10])] },
      ],
    })
    .mockResolvedValueOnce({
      reports: [
        {
          rows: [
            row(['click_whatsapp', 'current'], [5]),
            row(['click_email', 'previous'], [4]),
            row(['view_menu', 'current'], [20]),
          ],
        },
        { rows: [row(['carta'], [20]), row(['/raw?private=123'], [1])] },
        { rows: [row(['en'], [49]), row(['es'], [84]), row(['personal-data'], [1])] },
      ],
    });
  const report = await fetchReport(request, 30);
  expect(report.current).toEqual({ visitors: 120, visits: 133, views: 170, contacts: 5 });
  expect(report.previous.contacts).toBe(4);
  expect(report.menuViews).toBe(20);
  expect(report.channels).toEqual([{ label: 'social', count: 30 }]);
  expect(report.languages).toEqual([
    { label: 'es', count: 84 },
    { label: 'en', count: 49 },
  ]);
  expect(report.pages).toEqual([{ label: 'carta', count: 20 }]);
  expect(request.mock.calls.map(([requests]) => requests.length)).toEqual([5, 3]);
  expect(request.mock.calls[0][0][0].dateRanges).toEqual([
    { name: 'current', startDate: '30daysAgo', endDate: 'yesterday' },
    { name: 'previous', startDate: '60daysAgo', endDate: '31daysAgo' },
  ]);
});

it('recovers the exact manually created stream secret without creating another', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const stream = 'properties/100/dataStreams/200';
  const displayName = 'CodeCanario private transport';
  const path = stream + '/measurementProtocolSecrets';
  const name = path + '/secret_1';
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: 'fixture', expires_in: 3600 }))
    .mockResolvedValueOnce(Response.json({ measurementProtocolSecrets: [{ displayName, name }] }))
    .mockResolvedValueOnce(
      Response.json({ displayName, name, secretValue: 'fixture-secret-value' }),
    )
    .mockResolvedValueOnce(
      Response.json({
        measurementProtocolSecrets: [{ displayName, name: name.replace('/200/', '/300/') }],
      }),
    );
  const env = {
    GOOGLE_ANALYTICS_ACCOUNT_ID: '101',
    GOOGLE_ANALYTICS_CREDENTIALS: JSON.stringify({
      client_email: 'fixture@example.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    }),
  };
  const provider = googleAnalytics((key) => env[key as keyof typeof env], request);
  expect(await provider.findTransportSecret(stream)).toBe('fixture-secret-value');
  await expect(provider.findTransportSecret(stream)).rejects.toMatchObject({ status: 409 });
  expect(
    request.mock.calls.slice(1).map(([url, options]) => [String(url), options.method]),
  ).toEqual(
    [path, name, path].map((resource) => [
      'https://analyticsadmin.googleapis.com/v1beta/' + resource,
      'GET',
    ]),
  );
});
