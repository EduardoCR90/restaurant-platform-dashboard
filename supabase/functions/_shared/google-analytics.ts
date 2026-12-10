import { z } from 'zod';
import {
  analyticsReport,
  contactEvents,
  menuEvent,
  type AnalyticsPeriod,
} from '../../../shared/analytics.ts';

const oauthUrl = 'https://oauth2.googleapis.com/token';
const adminUrl = 'https://analyticsadmin.googleapis.com/';
const dataUrl = 'https://analyticsdata.googleapis.com/v1beta/';
const scopes =
  'https://www.googleapis.com/auth/analytics.edit https://www.googleapis.com/auth/analytics.readonly';
const encoder = new TextEncoder();
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

export class AnalyticsProviderError extends Error {
  constructor(
    public readonly status: number,
    public readonly modificationUncertain = false,
  ) {
    super('Analytics request failed');
  }
}

const credentials = z.object({ client_email: z.email(), private_key: z.string().min(100) });
const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
});
const propertySchema = z.object({
  name: z.string().regex(/^properties\/[0-9]+$/),
  parent: z.string(),
  displayName: z.string(),
  deleteTime: z.string().optional(),
});
const streamSchema = z.object({
  name: z.string().regex(/^properties\/[0-9]+\/dataStreams\/[0-9]+$/),
  type: z.literal('WEB_DATA_STREAM'),
  displayName: z.string(),
  webStreamData: z.object({
    measurementId: z.string().regex(/^G-[A-Z0-9]{6,20}$/),
    defaultUri: z.url(),
  }),
});
let cachedToken: { value: string; expires: number } | undefined;
let tokenRequest: Promise<string> | undefined;

export function googleAnalytics(
  env: (name: string) => string | undefined,
  fetcher: typeof fetch = fetch,
) {
  const account = (env('GOOGLE_ANALYTICS_ACCOUNT_ID') ?? '').trim().replace(/^accounts\//, '');
  if (!/^[0-9]+$/.test(account)) throw new AnalyticsProviderError(412);
  async function getToken() {
    if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
    if (tokenRequest) return tokenRequest;
    tokenRequest = (async () => {
      let identity;
      try {
        identity = credentials.parse(JSON.parse(env('GOOGLE_ANALYTICS_CREDENTIALS') ?? '{}'));
      } catch {
        throw new AnalyticsProviderError(412);
      }
      const claim = (value: unknown) => base64url(encoder.encode(JSON.stringify(value)));
      const now = Math.floor(Date.now() / 1000);
      const unsigned =
        claim({ alg: 'RS256', typ: 'JWT' }) +
        '.' +
        claim({
          iss: identity.client_email,
          scope: scopes,
          aud: oauthUrl,
          iat: now,
          exp: now + 3600,
        });
      const pkcs8 = Uint8Array.from(
        atob(identity.private_key.replace(/-----[^-]+-----|\s/g, '')),
        (char) => char.charCodeAt(0),
      );
      const key = await crypto.subtle.importKey(
        'pkcs8',
        pkcs8,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['sign'],
      );
      const signature = new Uint8Array(
        await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned)),
      );
      const response = await fetcher(oauthUrl, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: unsigned + '.' + base64url(signature),
        }),
      });
      if (!response.ok) throw new AnalyticsProviderError(response.status);
      const token = tokenSchema.parse(await response.json());
      cachedToken = { value: token.access_token, expires: Date.now() + token.expires_in * 1000 };
      return cachedToken.value;
    })();
    try {
      return await tokenRequest;
    } finally {
      tokenRequest = undefined;
    }
  }

  async function call(url: string, method = 'GET', body?: unknown, attempts = 1) {
    for (let attempt = 0; ; attempt++) {
      const token = await getToken();
      let response: Response;
      try {
        response = await fetcher(url, {
          method,
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
          headers: {
            Authorization: 'Bearer ' + token,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch {
        if (attempt + 1 >= attempts) throw new AnalyticsProviderError(503, method === 'POST');
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      if (response.ok) return response.status === 204 ? null : await response.json();
      const transient = [429, 500, 502, 503, 504].includes(response.status);
      if (!transient || attempt + 1 >= attempts)
        throw new AnalyticsProviderError(
          response.status,
          method === 'POST' && response.status >= 500,
        );
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  async function find(
    collection: string,
    filters: Record<string, string>,
    field: 'properties' | 'dataStreams' | 'customDimensions',
    name: string,
  ) {
    const matches: unknown[] = [];
    let pageToken = '';
    for (let page = 0; page < 24; page++) {
      const query = new URLSearchParams({
        ...filters,
        pageSize: '200',
        ...(pageToken ? { pageToken } : {}),
      });
      const result = await call(adminUrl + 'v1beta/' + collection + '?' + query);
      for (const resource of result[field] ?? []) {
        if ((field === 'customDimensions' ? resource.parameterName : resource.displayName) === name)
          matches.push(resource);
      }
      pageToken = result.nextPageToken ?? '';
      if (!pageToken) return matches;
    }
    throw new AnalyticsProviderError(409);
  }
  function property(name: string) {
    if (!/^properties\/[0-9]+$/.test(name)) throw new AnalyticsProviderError(409);
    return name;
  }

  return {
    account: 'accounts/' + account,
    async getProperty(name: string) {
      return propertySchema.parse(await call(adminUrl + 'v1beta/' + property(name)));
    },
    async findProperties(name: string, includeDeleted = false) {
      return z.array(propertySchema).parse(
        await find(
          'properties',
          {
            filter: 'parent:accounts/' + account,
            ...(includeDeleted ? { showDeleted: 'true' } : {}),
          },
          'properties',
          name,
        ),
      );
    },
    async createProperty(displayName: string, timeZone: string) {
      return propertySchema.parse(
        await call(adminUrl + 'v1beta/properties', 'POST', {
          displayName,
          parent: 'accounts/' + account,
          timeZone,
          currencyCode: 'EUR',
        }),
      );
    },
    async findStreams(propertyName: string, displayName: string) {
      return z
        .array(streamSchema)
        .parse(await find(property(propertyName) + '/dataStreams', {}, 'dataStreams', displayName));
    },
    async createStream(propertyName: string, displayName: string, defaultUri: string) {
      return streamSchema.parse(
        await call(adminUrl + 'v1beta/' + property(propertyName) + '/dataStreams', 'POST', {
          displayName,
          type: 'WEB_DATA_STREAM',
          webStreamData: { defaultUri },
        }),
      );
    },
    async updateStream(name: string, origin: string) {
      if (!/^properties\/[0-9]+\/dataStreams\/[0-9]+$/.test(name))
        throw new AnalyticsProviderError(409);
      await call(adminUrl + 'v1beta/' + name + '?updateMask=webStreamData.defaultUri', 'PATCH', {
        webStreamData: { defaultUri: origin },
      });
    },
    async findTransportSecret(streamName: string) {
      if (!/^properties\/[0-9]+\/dataStreams\/[0-9]+$/.test(streamName))
        throw new AnalyticsProviderError(409);
      const response = await call(
        adminUrl + 'v1beta/' + streamName + '/measurementProtocolSecrets',
      );
      if (response.nextPageToken) throw new AnalyticsProviderError(409);
      const entries = (response.measurementProtocolSecrets ?? []).filter(
        (item: { displayName?: string }) => item.displayName === 'CodeCanario private transport',
      );
      if (entries.length > 1) throw new AnalyticsProviderError(409);
      if (!entries.length) return null;
      const secret = z.string().min(12);
      if (secret.safeParse(entries[0].secretValue).success)
        return secret.parse(entries[0].secretValue);
      const name = entries[0].name;
      const prefix = streamName + '/measurementProtocolSecrets/';
      if (
        typeof name !== 'string' ||
        !name.startsWith(prefix) ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(name.slice(prefix.length))
      )
        throw new AnalyticsProviderError(409);
      const recovered = await call(adminUrl + 'v1beta/' + name);
      if (recovered.name !== name || recovered.displayName !== 'CodeCanario private transport')
        throw new AnalyticsProviderError(409);
      return secret.parse(recovered.secretValue);
    },
    async createTransportSecret(streamName: string) {
      if (!/^properties\/[0-9]+\/dataStreams\/[0-9]+$/.test(streamName))
        throw new AnalyticsProviderError(409);
      return z.object({ secretValue: z.string().min(12) }).parse(
        await call(adminUrl + 'v1beta/' + streamName + '/measurementProtocolSecrets', 'POST', {
          displayName: 'CodeCanario private transport',
        }),
      ).secretValue;
    },
    async configurePrivacy(propertyName: string, streamName: string) {
      if (
        !streamName.startsWith(property(propertyName) + '/dataStreams/') ||
        !/^properties\/[0-9]+\/dataStreams\/[0-9]+$/.test(streamName)
      )
        throw new AnalyticsProviderError(409);
      await call(
        adminUrl +
          'v1alpha/' +
          streamName +
          '/enhancedMeasurementSettings?updateMask=streamEnabled',
        'PATCH',
        { streamEnabled: false },
      );
      const signals = adminUrl + 'v1alpha/' + propertyName + '/googleSignalsSettings';
      const current = await call(signals);
      if (current.state !== 'GOOGLE_SIGNALS_DISABLED')
        await call(signals + '?updateMask=state', 'PATCH', { state: 'GOOGLE_SIGNALS_DISABLED' });
    },
    async ensureDimensions(propertyName: string) {
      const path = property(propertyName) + '/customDimensions';
      for (const [parameterName, displayName] of [
        ['content_language', 'Idioma del contenido'],
        ['content_page', 'Página del contenido'],
        ['traffic_channel', 'Canal de procedencia'],
      ]) {
        const matches = await find(path, {}, 'customDimensions', parameterName);
        if (!matches.length) {
          await call(adminUrl + 'v1beta/' + path, 'POST', {
            parameterName,
            displayName,
            scope: 'EVENT',
          });
        } else if (
          matches.length !== 1 ||
          !z.object({ scope: z.literal('EVENT') }).safeParse(matches[0]).success
        ) {
          throw new AnalyticsProviderError(409);
        }
      }
    },
    async deleteProperty(propertyName: string) {
      await call(adminUrl + 'v1beta/' + property(propertyName), 'DELETE');
    },
    getReport: (propertyName: string, period: AnalyticsPeriod) =>
      fetchReport(
        (reports) =>
          call(
            dataUrl + property(propertyName) + ':batchRunReports',
            'POST',
            { requests: reports },
            2,
          ),
        period,
      ),
  };
}

function eventFilter(events: string[]) {
  return {
    filter: { fieldName: 'eventName', inListFilter: { values: events, caseSensitive: true } },
  };
}
const dimension = (name: string) => ({ name });
const metric = (name: string) => ({ name });

type Rows = Array<{ dims: string[]; counts: number[] }>;
const batch = z.object({
  reports: z.array(
    z.object({
      rows: z
        .array(
          z.object({
            dimensionValues: z.array(z.object({ value: z.string().optional() })).optional(),
            metricValues: z.array(z.object({ value: z.string() })),
          }),
        )
        .optional(),
    }),
  ),
});
function safeCount(value: string) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : 0;
}
function collect(rows: Rows, group: (label: string) => string | undefined) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const label = group(row.dims[0] ?? '');
    if (label) totals.set(label, (totals.get(label) ?? 0) + row.counts[0]);
  }
  return [...totals].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
}
function reportPage(value: string) {
  if (
    /^(inicio|carta|restaurante|reservas|blog|aviso-legal|privacidad|cookies|(?:pagina|articulo)\/[a-f0-9]{16})$/.test(
      value,
    )
  )
    return value;
  return undefined;
}

export async function fetchReport(
  request: (reports: unknown[]) => Promise<unknown>,
  period: AnalyticsPeriod,
) {
  const current = { name: 'current', startDate: `${period}daysAgo`, endDate: 'yesterday' };
  const previous = {
    name: 'previous',
    startDate: `${period * 2}daysAgo`,
    endDate: `${period + 1}daysAgo`,
  };
  const make = (
    dimensions: string[],
    metrics: string[],
    options: Record<string, unknown> = {},
  ) => ({
    dateRanges: [current],
    dimensions: dimensions.map(dimension),
    metrics: metrics.map(metric),
    ...options,
  });
  const grouped = (dimensionName: string, metricName: string) =>
    make([dimensionName], [metricName], {
      limit: '100',
      orderBys: [{ metric: { metricName }, desc: true }],
    });
  const batches = await Promise.all([
    request([
      make([], ['activeUsers', 'sessions', 'screenPageViews'], { dateRanges: [current, previous] }),
      make(['date'], ['activeUsers', 'sessions'], {
        orderBys: [{ dimension: { dimensionName: 'date' } }],
      }),
      grouped('country', 'activeUsers'),
      grouped('deviceCategory', 'sessions'),
      grouped('customEvent:traffic_channel', 'sessions'),
    ]),
    request([
      make(['eventName'], ['eventCount'], {
        dateRanges: [current, previous],
        dimensionFilter: eventFilter([...contactEvents, menuEvent]),
      }),
      make(['customEvent:content_page'], ['screenPageViews'], {
        dimensionFilter: eventFilter(['page_view']),
        limit: '50',
        orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
      }),
      make(['customEvent:content_language'], ['sessions'], {
        dimensionFilter: eventFilter(['page_view']),
        limit: '20',
      }),
    ]),
  ]);
  const reports = batches
    .flatMap((result) => batch.parse(result).reports)
    .map((report) =>
      (report.rows ?? []).map((row) => ({
        dims: row.dimensionValues?.map((value) => value.value ?? '') ?? [],
        counts: row.metricValues.map((value) => safeCount(value.value)),
      })),
    );
  if (reports.length !== 8) throw new AnalyticsProviderError(502);
  const [totals, timeline, countries, devices, channels, events, pages, languages] = reports;
  const eventRows = (range: string) => events.filter((row) => row.dims.includes(range));
  const contacts = (range: string) =>
    eventRows(range)
      .filter((row) => contactEvents.some((e) => row.dims.includes(e)))
      .reduce((sum, row) => sum + row.counts[0], 0);
  const total = (range: string) => {
    const counts = totals.find((row) => row.dims.includes(range))?.counts ?? [0, 0, 0];
    return { visitors: counts[0], visits: counts[1], views: counts[2], contacts: contacts(range) };
  };
  return analyticsReport.parse({
    current: total('current'),
    previous: total('previous'),
    series: timeline
      .filter((row) => /^\d{8}$/.test(row.dims[0]))
      .map((row) => ({ date: row.dims[0], visitors: row.counts[0], visits: row.counts[1] })),
    countries: collect(countries, (value) =>
      /^[\p{L}\p{M} .,&’'()-]{1,100}$/u.test(value) ? value : undefined,
    ),
    devices: collect(devices, (value) =>
      ['mobile', 'desktop', 'tablet'].includes(value) ? value : 'other',
    ),
    channels: collect(
      channels,
      (value) =>
        ({
          organic: 'organic',
          social: 'social',
          direct: 'direct',
          referral: 'referral',
          'Organic Search': 'organic',
          'Organic Social': 'social',
          'Paid Social': 'social',
          Direct: 'direct',
          Referral: 'referral',
        })[value] ?? 'other',
    ),
    pages: collect(pages, reportPage),
    languages: collect(languages, (value) =>
      /^[a-z]{2}(?:-[a-z]{2})?$/.test(value) ? value : undefined,
    ),
    contacts: contactEvents.map((label) => ({
      label,
      count: eventRows('current').find((row) => row.dims.includes(label))?.counts[0] ?? 0,
    })),
    menuViews: eventRows('current').find((row) => row.dims.includes(menuEvent))?.counts[0] ?? 0,
  });
}
