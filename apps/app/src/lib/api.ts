import axios from 'axios';

// ─── Centralized API client ────────────────────────────────────────────────────
// All auth is cookie-based (httpOnly). No manual token management needed.
// withCredentials ensures cookies are sent on every request automatically.
const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:10311',
  withCredentials: true,
});

// ─── CSRF Interceptor ─────────────────────────────────────────────────────────
let csrfFetchPromise: Promise<unknown> | null = null;

function getCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(^| )csrf_token=([^;]+)/);
  return match ? match[2] : null;
}

async function ensureCsrfToken(baseURL: string): Promise<string | null> {
  const token = getCsrfToken();
  if (token) return token;
  if (!csrfFetchPromise) {
    csrfFetchPromise = axios
      .get(`${baseURL.replace(/\/$/, '')}/`, { withCredentials: true })
      .catch(() => undefined)
      .finally(() => {
        csrfFetchPromise = null;
      });
  }
  await csrfFetchPromise;
  return getCsrfToken();
}

api.interceptors.request.use(async (config) => {
  if (typeof document !== 'undefined' && ['post', 'put', 'patch', 'delete'].includes(config.method ?? '')) {
    const baseURL = config.baseURL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:10311';
    const token = await ensureCsrfToken(baseURL);
    if (token) {
      config.headers['X-CSRF-Token'] = token;
    }
  }
  return config;
});

// ─── Response: auto-refresh on 401 ────────────────────────────────────────────
let isRefreshing = false;
type QueueEntry = { resolve: () => void; reject: (err: unknown) => void };
let waitQueue: Array<QueueEntry> = [];

function flushQueue(error?: unknown): void {
  waitQueue.forEach(({ resolve, reject }) => {
    if (error) reject(error);
    else resolve();
  });
  waitQueue = [];
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config as typeof err.config & { _retry?: boolean };
    const skipRefreshUrls = ['/auth/login', '/auth/register', '/auth/refresh'];
    const isAuthEndpoint = skipRefreshUrls.some((u) => original?.url?.includes(u));
    if (err.response?.status !== 401 || original?._retry || isAuthEndpoint) {
      return Promise.reject(err);
    }

    if (isRefreshing) {
      return new Promise<void>((resolve, reject) => {
        waitQueue.push({ resolve, reject });
      }).then(() => {
        if (original) original._retry = true;
        return api(original);
      });
    }

    if (original) original._retry = true;
    isRefreshing = true;

    try {
      await api.post('/auth/refresh');
      flushQueue();
      return api(original);
    } catch (refreshErr: unknown) {
      flushQueue(refreshErr);
      const status = (refreshErr as { response?: { status?: number } })?.response?.status;
      if ((status === 401 || status === 403) && typeof window !== 'undefined') {
        try {
          const { useAuthStore } = await import('@/stores/auth.store');
          useAuthStore.setState({ user: null, isAuthenticated: false });
        } catch {
          // ignore
        }
        if (!window.location.pathname.startsWith('/auth')) {
          fetch('/api/auth/logout', { method: 'POST' }).finally(() => {
            window.location.href = `/auth/login?next=${encodeURIComponent(window.location.pathname)}`;
          });
        }
      }
      return Promise.reject(err);
    } finally {
      isRefreshing = false;
    }
  },
);

export default api;

// ─── Server Component Fetch Utility ─────────────────────────────────────────────
export async function apiFetch(endpoint: string, options: RequestInit = {}) {
  let cookieString = '';
  if (typeof window === 'undefined') {
    const { cookies } = await import('next/headers');
    const cookieStore = await cookies();
    cookieString = cookieStore
      .getAll()
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');
  }

  const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:10311';
  const serverUrl = baseUrl.replace('localhost', '127.0.0.1');
  const url = `${serverUrl}${endpoint}`;

  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      ...(cookieString ? { cookie: cookieString } : {}),
    },
  });
}
