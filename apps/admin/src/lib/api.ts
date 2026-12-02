import axios from 'axios';

// ─── Centralized API client ────────────────────────────────────────────────────
// Auth is cookie-based (httpOnly). withCredentials ensures cookies are sent.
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
let queue: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];

function flushQueue(error?: unknown) {
  queue.forEach(({ resolve, reject }) => {
    if (error) reject(error);
    else resolve();
  });
  queue = [];
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const orig = err.config as typeof err.config & { _retry?: boolean };
    const skipRefreshUrls = ['/auth/login', '/auth/register', '/auth/refresh'];
    const isAuthEndpoint = skipRefreshUrls.some((u) => orig.url?.includes(u));
    if (err.response?.status !== 401 || orig._retry || isAuthEndpoint) return Promise.reject(err);

    if (isRefreshing) {
      return new Promise<void>((resolve, reject) => {
        queue.push({ resolve, reject });
      }).then(() => {
        orig._retry = true;
        return api(orig);
      });
    }

    orig._retry = true;
    isRefreshing = true;
    try {
      await api.post('/auth/refresh');
      flushQueue();
      return api(orig);
    } catch (refreshErr: unknown) {
      flushQueue(refreshErr);
      const status = (refreshErr as { response?: { status?: number } })?.response?.status;
      if (status === 401 || status === 403) {
        if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/auth')) {
          fetch('/api/auth/logout', { method: 'POST' }).finally(() => {
            window.location.href = '/auth/login';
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
