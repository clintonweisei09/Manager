import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/firebase.ts', () => ({
  auth: { currentUser: null },
  getCachedGoogleAccessToken: () => null,
}));

import { parseApiResponse, resolveApiRequestUrl } from '../src/lib/apiClient.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API responses on static hosting', () => {
  it('does not send API requests to GitHub Pages', () => {
    vi.stubGlobal('window', { location: { hostname: 'clintonweisei09.github.io' } });

    expect(() => resolveApiRequestUrl('/api/health')).toThrow(/not hosted on GitHub Pages/);
  });

  it('does not expose an HTML 404 response as an API error', async () => {
    const response = new Response('<!DOCTYPE html><html><body>404</body></html>', {
      status: 404,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });

    await expect(parseApiResponse(response)).rejects.toThrow(/returned an HTML page instead of JSON/);
  });
});
