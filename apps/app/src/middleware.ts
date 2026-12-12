import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SUPPORTED_LOCALES, DEFAULT_LOCALE } from '@/i18n/request';

const PUBLIC_PATHS = ['/auth'];
const ALLOW_WHEN_AUTHENTICATED = ['/auth/verify-email', '/auth/reset-password'];

export default function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const accessToken = req.cookies.get('access_token')?.value;
  const refreshToken = req.cookies.get('refresh_token')?.value;
  const hasSession = Boolean(accessToken || refreshToken);

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
  const allowWhenAuth = ALLOW_WHEN_AUTHENTICATED.some(
    (p) => pathname === p || pathname.startsWith(p + '/'),
  );

  // Unauthenticated users trying to access protected routes -> redirect to login
  if (!isPublic && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/auth/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  // Authenticated users trying to access login/register -> redirect to dashboard root
  if (isPublic && hasSession && !allowWhenAuth) {
    return NextResponse.redirect(new URL('/', req.url));
  }

  // Set locale cookie if missing
  const response = NextResponse.next();
  if (!req.cookies.has('locale')) {
    const acceptLang = req.headers.get('accept-language') ?? '';
    const preferred = acceptLang.split(',')[0]?.split('-')[0]?.toLowerCase() ?? '';
    const locale = (SUPPORTED_LOCALES as readonly string[]).includes(preferred)
      ? preferred
      : DEFAULT_LOCALE;
    response.cookies.set('locale', locale, { path: '/', maxAge: 60 * 60 * 24 * 365 });
  }

  return response;
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|sw\\.js|favicon.ico|favicon.png|icon.png|public/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};

