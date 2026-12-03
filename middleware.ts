import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, sessionToken } from './lib/auth';

// These authenticate themselves with bearer tokens (extension / Vercel cron).
const PUBLIC = ['/login', '/api/login', '/api/ingest', '/api/cron'];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // DASHBOARD_PUBLIC=true: the owner chose to open the whole dashboard to anyone with the link.
  if (process.env.DASHBOARD_PUBLIC === 'true') {
    if (pathname === '/login') return NextResponse.redirect(new URL('/', req.url));
    return NextResponse.next();
  }

  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();

  const expected = await sessionToken();
  if (!expected) {
    if (process.env.NODE_ENV !== 'production') return NextResponse.next(); // local dev without a password
    return new NextResponse('Set DASHBOARD_PASSWORD to enable the dashboard.', { status: 503 });
  }
  if (req.cookies.get(SESSION_COOKIE)?.value === expected) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  return NextResponse.redirect(new URL('/login', req.url));
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'] };
