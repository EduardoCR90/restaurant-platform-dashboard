import { describe, expect, it } from 'vitest';
import { measurementPayload, trackingInput } from '../shared/analytics-transport';

const request = {
  site: 'G-TEST123456',
  client: '123.456',
  session: 1700000000,
  page: 'carta',
  language: 'en',
  device: 'mobile',
  channel: 'direct',
  events: ['page_view', 'view_menu'],
};

describe('analytics transport', () => {
  it('rejects unknown context and duplicate events', () => {
    for (const extra of [
      { email: 'fixture@example.com' },
      { url: 'https://example.com/?private' },
      { page: 'carta?private' },
      { events: ['page_view', 'page_view'] },
      { page: 'inicio' },
    ]) {
      expect(trackingInput.safeParse({ ...request, ...extra }).success).toBe(false);
    }
  });

  it('constructs the only URL sent to Google from trusted site configuration', () => {
    const payload = measurementPayload(
      trackingInput.parse(request),
      'https://fixture.example/restaurant/?private=1#fragment',
      'ES',
    );
    expect(payload).toMatchObject({
      client_id: '123.456',
      consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' },
      user_location: { country_id: 'ES' },
      events: [
        {
          name: 'page_view',
          params: {
            page_location: 'https://fixture.example/restaurant/en/carta/',
            traffic_channel: 'direct',
          },
        },
        { name: 'view_menu' },
      ],
    });
    expect(JSON.stringify(payload)).not.toMatch(/private|fragment|G-TEST123456/);
    expect(
      measurementPayload(trackingInput.parse(request), 'https://fixture.example', 'XX'),
    ).not.toHaveProperty('user_location');
  });
});
