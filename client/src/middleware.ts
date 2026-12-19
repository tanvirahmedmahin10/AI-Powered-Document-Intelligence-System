import { NextResponse, type NextRequest } from 'next/server';

const AUTH_ROUTES = ['/login', '/register'];

function hasSessionCookie(req: NextRequest): boolean {
  return Boolean(
    req.cookies.get('__Secure-better-auth.session_token')?.value ||
      req.cookies.get('better-auth.session_token')?.value
  );
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Always allow Better Auth API routes and Next.js internals
  if (pathname.startsWith('/api/auth') || pathname.startsWith('/_next') || pathname === '/favicon.ico') {
    return NextResponse.next();
  }

  const isAuthPage = AUTH_ROUTES.some((route) => pathname.startsWith(route));
  const loggedIn = hasSessionCookie(req);

  if (!loggedIn && !isAuthPage) {
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (loggedIn && isAuthPage) {
    return NextResponse.redirect(new URL('/', req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
