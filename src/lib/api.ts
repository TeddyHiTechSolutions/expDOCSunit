import { useAuthStore } from '../store/useAuthStore';

let refreshPromise: Promise<string | null> | null = null;

function handlePotentialDbError(status: number, body: any) {
  if (status === 503 || body?.code === 'DB_UNAVAILABLE') {
    useAuthStore.getState().setDbError({
      message: body?.error || 'Unable to connect to the remote MySQL database.',
      host: body?.database?.host,
      port: body?.database?.port,
      database: body?.database?.database,
    });
  }
}

export async function checkDatabaseHealth(forceRetry = false): Promise<boolean> {
  try {
    const res = await fetch(forceRetry ? '/api/health/retry' : '/api/health', {
      method: forceRetry ? 'POST' : 'GET',
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      handlePotentialDbError(res.status || 503, data);
      return false;
    }
    useAuthStore.getState().setDbError(null);
    return true;
  } catch {
    useAuthStore.getState().setDbError({
      message: 'Backend server or remote MySQL database is unreachable.',
    });
    return false;
  }
}

export async function refreshAuthSession(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const rt = useAuthStore.getState().refreshToken;
  refreshPromise = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(rt ? { refreshToken: rt } : {}),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        if (res.status === 503 || errBody?.code === 'DB_UNAVAILABLE') {
          handlePotentialDbError(res.status, errBody);
          return null;
        }
        useAuthStore.getState().clearSession();
        return null;
      }
      const data = await res.json();
      useAuthStore.getState().setSession(data);
      return data.accessToken as string;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const store = useAuthStore.getState();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (store.accessToken) {
    headers.set('Authorization', `Bearer ${store.accessToken}`);
  }

  let res = await fetch(url, { ...options, headers, credentials: 'include' });

  if (res.status === 401 && !url.includes('/auth/login') && !url.includes('/auth/refresh')) {
    const nextToken = await refreshAuthSession();
    if (nextToken) {
      headers.set('Authorization', `Bearer ${nextToken}`);
      res = await fetch(url, { ...options, headers, credentials: 'include' });
    }
  }

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    let errBody: any = null;
    try {
      errBody = await res.json();
      if (errBody?.error) errMsg = errBody.error;
    } catch {
      // ignore
    }
    handlePotentialDbError(res.status, errBody);
    throw new Error(errMsg);
  }

  if (useAuthStore.getState().dbError) {
    useAuthStore.getState().setDbError(null);
  }
  return res.json() as Promise<T>;
}

export async function apiDownloadBlob(
  url: string,
  options: RequestInit = {}
): Promise<Blob> {
  const store = useAuthStore.getState();
  const headers = new Headers(options.headers || {});
  if (store.accessToken) {
    headers.set('Authorization', `Bearer ${store.accessToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res = await fetch(url, { ...options, headers, credentials: 'include' });
  if (res.status === 401) {
    const nextToken = await refreshAuthSession();
    if (nextToken) {
      headers.set('Authorization', `Bearer ${nextToken}`);
      res = await fetch(url, { ...options, headers, credentials: 'include' });
    }
  }
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    let errBody: any = null;
    try {
      errBody = await res.json();
      if (errBody?.error) msg = errBody.error;
    } catch {
      // ignore
    }
    handlePotentialDbError(res.status, errBody);
    throw new Error(msg);
  }
  return res.blob();
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
