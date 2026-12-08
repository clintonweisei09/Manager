import { auth, getCachedGoogleAccessToken } from './firebase.ts';

type ApiFetchOptions = RequestInit & {
  includeGoogleAccessToken?: boolean;
  googleAccessToken?: string | null;
};

const GITHUB_PAGES_API_ERROR =
  'This action needs the app backend, which is not hosted on GitHub Pages. Deploy the API server separately to use backend features.';
const HTML_API_RESPONSE_ERROR =
  'The API returned an HTML page instead of JSON. Backend features require a separately hosted API server.';

export function resolveApiRequestUrl(url: string): string {
  if (
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase().endsWith('.github.io') &&
    /^\/api(?:\/|$)/.test(url)
  ) {
    throw new Error(GITHUB_PAGES_API_ERROR);
  }

  return url;
}

export async function parseApiResponse(response: Response): Promise<unknown> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    return response.json();
  }

  const body = await response.text();
  if (
    contentType.includes('text/html') ||
    /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(body)
  ) {
    throw new Error(HTML_API_RESPONSE_ERROR);
  }

  return { error: body };
}

function getApiErrorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const error = data.error;
    if (typeof error === 'string' && error.trim()) {
      return error;
    }
  }

  return `Request failed with status ${status}`;
}

function attachGoogleAccessToken(
  headers: Headers,
  options: ApiFetchOptions,
  requirePresent: boolean
): BodyInit | null | undefined {
  if (!options.includeGoogleAccessToken) {
    return options.body;
  }

  const googleToken = options.googleAccessToken || getCachedGoogleAccessToken();
  if (!googleToken) {
    if (requirePresent) {
      throw new Error('Missing Google OAuth access token. Reconnect Gmail first.');
    }
    return options.body;
  }

  headers.set('x-google-access-token', googleToken);

  const method = (options.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && typeof options.body === 'string') {
    try {
      const parsed = JSON.parse(options.body) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && !parsed.googleAccessToken) {
        return JSON.stringify({ ...parsed, googleAccessToken: googleToken });
      }
    } catch {
      // Non-JSON body; header carries token
    }
  }

  return options.body;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in first.');
  }

  const idToken = await user.getIdToken();
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${idToken}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const body = attachGoogleAccessToken(headers, options, true);

  const response = await fetch(resolveApiRequestUrl(url), {
    ...options,
    body,
    headers,
  });

  const data = await parseApiResponse(response);

  if (!response.ok) {
    throw new Error(getApiErrorMessage(data, response.status));
  }

  return data as T;
}

export async function apiFetchRaw<T = unknown>(
  url: string,
  options: ApiFetchOptions = {}
): Promise<{ httpStatus: number; ok: boolean; data: T }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in first.');
  }

  const idToken = await user.getIdToken();
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${idToken}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const body = attachGoogleAccessToken(headers, options, false);

  const response = await fetch(resolveApiRequestUrl(url), {
    ...options,
    body,
    headers,
  });

  const data = (await parseApiResponse(response)) as T;

  return {
    httpStatus: response.status,
    ok: response.ok,
    data,
  };
}
