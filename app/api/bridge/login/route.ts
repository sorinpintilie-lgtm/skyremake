import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createSessionValue, DASHBOARD_COOKIE, getDashboardConfig, hasDashboardCredentials } from '@/lib/dashboard-auth';
import { verifyTurnstile } from '@/lib/turnstile';

// Constant-time comparison, so response timing doesn't reveal how much of a guess was right.
function safeEqual(a: string, b: string) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export async function POST(request: NextRequest) {
  if (!hasDashboardCredentials()) {
    return NextResponse.json({ ok: false, error: 'Dashboard auth env vars are missing' }, { status: 500 });
  }

  const { username, password, turnstileToken } = (await request.json().catch(() => ({}))) as {
    username?: string;
    password?: string;
    turnstileToken?: string;
  };

  const clientIp =
    request.headers.get('x-nf-client-connection-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (!(await verifyTurnstile(turnstileToken, clientIp))) {
    return NextResponse.json({ ok: false, error: 'Verificarea anti-bot a eșuat. Reîncearcă.' }, { status: 403 });
  }

  const cfg = getDashboardConfig();
  const userOk = safeEqual(username ?? '', cfg.username);
  const passOk = safeEqual(password ?? '', cfg.password);
  if (!userOk || !passOk) {
    return NextResponse.json({ ok: false, error: 'Credențiale invalide' }, { status: 401 });
  }

  const store = await cookies();
  store.set(DASHBOARD_COOKIE, createSessionValue(cfg.username, cfg.sessionSecret), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });

  return NextResponse.json({ ok: true });
}
