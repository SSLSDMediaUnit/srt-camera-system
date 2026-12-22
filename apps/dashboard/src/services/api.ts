import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  type ApiResponse
} from '@srt/shared';

function readCookie(name: string): string | null {
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split('=').slice(1).join('=')) : null;
}

let inMemoryCsrf: string | null = null;
export function setCsrfToken(token: string | null) {
  inMemoryCsrf = token;
}

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: unknown
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers ?? {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = inMemoryCsrf ?? readCookie(CSRF_COOKIE_NAME);
    if (csrf) {
      headers.set(CSRF_HEADER_NAME, csrf);
    }
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include'
  });

  const payload = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!res.ok || !payload || !payload.ok) {
    const err = payload && !payload.ok ? payload.error : { code: 'HTTP_ERROR', message: res.statusText };
    throw new ApiClientError(err.code, err.message, res.status, err.details);
  }

  return payload.data;
}
