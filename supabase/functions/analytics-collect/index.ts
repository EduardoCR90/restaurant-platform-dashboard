import { z } from 'zod';
import { measurementPayload, trackingInput } from '../../../shared/analytics-transport.ts';
import { measurementId } from '../../../shared/analytics.ts';
import { publicationAdmin } from '../_shared/publications.ts';
import {
  credentialKeyring,
  decryptIntegrationCredential,
} from '../_shared/integration-credentials.ts';
import { limitedJson } from '../_shared/http.ts';

const registeredSite = z.object({
  restaurant_id: z.uuid(),
  measurement_id: measurementId,
  site_url: z.url(),
  secret: z.unknown(),
});

Deno.serve(async (request) => {
  const origin = request.headers.get('Origin') ?? '';
  if (
    request.method !== 'POST' ||
    !/^https:\/\/[a-zA-Z0-9.-]{1,253}$/.test(origin) ||
    !request.headers.get('Content-Type')?.toLowerCase().startsWith('text/plain')
  )
    return new Response(null, { status: 403 });
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  try {
    const input = trackingInput.safeParse(await limitedJson(request, 2048));
    if (!input.success) return new Response(null, { status: 422, headers });
    const data = await publicationAdmin().rpc('restaurant_analytics_transport', {
      action: 'collect',
      measurement: input.data.site,
      origin,
    });
    if (data.error || !data.data)
      return new Response(null, { status: data.error ? 503 : 403, headers });
    const site = registeredSite.parse(data.data);
    const secret = await decryptIntegrationCredential(
      site.secret,
      site.restaurant_id,
      credentialKeyring((name) => Deno.env.get(name)),
      'analytics',
    );
    const endpoint = new URL('https://region1.google-analytics.com/mp/collect');
    endpoint.searchParams.set('measurement_id', site.measurement_id);
    endpoint.searchParams.set('api_secret', secret);
    const forwarded = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify(
        measurementPayload(input.data, site.site_url, request.headers.get('CF-IPCountry')),
      ),
    });
    return new Response(null, { status: forwarded.ok ? 204 : 503, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
});
