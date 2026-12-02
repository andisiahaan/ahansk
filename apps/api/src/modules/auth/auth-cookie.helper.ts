import type { Response } from 'express';

const COOKIE_DEFAULTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
};

export function parseDurationToMs(
  duration: string | undefined,
  defaultMs: number,
): number {
  if (!duration) return defaultMs;
  const match = duration.match(/^(\d+)([smhd])?$/);
  if (!match) return defaultMs;
  const value = parseInt(match[1], 10);
  const unit = match[2] ?? 's';
  switch (unit) {
    case 's':
      return value * 1000;
    case 'm':
      return value * 60 * 1000;
    case 'h':
      return value * 60 * 60 * 1000;
    case 'd':
      return value * 24 * 60 * 60 * 1000;
    default:
      return defaultMs;
  }
}

export function getCookieDomain(req: {
  headers: Record<string, string | string[] | undefined>;
}): string | undefined {
  if (process.env.COOKIE_DOMAIN) {
    return process.env.COOKIE_DOMAIN;
  }
  const rawHost = String(
    req.headers['x-forwarded-host'] ?? req.headers['host'] ?? '',
  )
    .split(',')[0]
    .trim();
  const host = rawHost.split(':')[0];
  if (!host || host === 'localhost' || host === '127.0.0.1') return undefined;
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host)) return undefined;
  const parts = host.split('.');
  return parts.length >= 2 ? '.' + parts.slice(-2).join('.') : undefined;
}

function buildCookieOptions(req: {
  headers: Record<string, string | string[] | undefined>;
}) {
  const domain = getCookieDomain(req);
  const isLocalhost = !domain;
  return {
    ...COOKIE_DEFAULTS,
    domain,
    sameSite: isLocalhost ? ('lax' as const) : ('none' as const),
    secure: !isLocalhost,
    path: '/',
  };
}

export function setAuthCookies(
  req: { headers: Record<string, string | string[] | undefined> },
  res: Response,
  accessToken: string,
  refreshToken: string,
  refreshExpiresAt: Date,
  accessExpiresStr = '15m',
): void {
  const opts = buildCookieOptions(req);
  const accessMaxAge = parseDurationToMs(accessExpiresStr, 15 * 60 * 1000);
  const accessExpiresDate = new Date(Date.now() + accessMaxAge);

  // Clear any legacy restricted-path cookie first
  res.clearCookie('refresh_token', { ...opts, path: '/auth/refresh' });
  res.cookie('access_token', accessToken, {
    ...opts,
    maxAge: accessMaxAge,
    expires: accessExpiresDate,
  });
  res.cookie('refresh_token', refreshToken, {
    ...opts,
    maxAge: Math.max(0, refreshExpiresAt.getTime() - Date.now()),
    expires: refreshExpiresAt,
  });
}

export function setAccessTokenCookie(
  req: { headers: Record<string, string | string[] | undefined> },
  res: Response,
  accessToken: string,
  accessExpiresStr = '15m',
): void {
  const opts = buildCookieOptions(req);
  const accessMaxAge = parseDurationToMs(accessExpiresStr, 15 * 60 * 1000);
  const accessExpiresDate = new Date(Date.now() + accessMaxAge);

  res.cookie('access_token', accessToken, {
    ...opts,
    maxAge: accessMaxAge,
    expires: accessExpiresDate,
  });
}

export function clearAuthCookies(
  req: { headers: Record<string, string | string[] | undefined> },
  res: Response,
): void {
  const opts = buildCookieOptions(req);
  res.clearCookie('access_token', { ...opts });
  res.clearCookie('refresh_token', { ...opts });
  res.clearCookie('refresh_token', { ...opts, path: '/auth/refresh' });
}
