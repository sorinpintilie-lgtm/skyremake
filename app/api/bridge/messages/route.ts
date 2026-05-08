import { NextRequest, NextResponse } from 'next/server';
import { isDashboardAuthenticated } from '@/lib/dashboard-auth';
import { acknowledgeInboxMessage, listInboxMessages } from '@/lib/whatsapp-inbox';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  if (!(await isDashboardAuthenticated())) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(request.url);
  const contactId = url.searchParams.get('contactId') ?? '';
  const directionParam = url.searchParams.get('direction');
  const direction = directionParam === 'inbound' || directionParam === 'outbound' ? directionParam : undefined;
  const limitParam = Number(url.searchParams.get('limit') ?? (contactId ? '1000' : '5000'));
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.trunc(limitParam), 1), 5000) : (contactId ? 1000 : 5000);

  try {
    const items = await listInboxMessages({
      contactId: contactId || undefined,
      direction,
      limit,
    });

    return NextResponse.json({
      ok: true,
      count: items.length,
      items: items.sort((a, b) => (a.receivedAt > b.receivedAt ? 1 : -1)),
    });
  } catch (error) {
    console.error('[api/bridge/messages] Failed to load messages', error);
    return NextResponse.json({ ok: false, error: 'Failed to load messages' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!(await isDashboardAuthenticated())) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json()) as { messageIds?: string[] };
  const ids = Array.isArray(body.messageIds) ? body.messageIds : [];

  try {
    const updated = await Promise.all(ids.map((id) => acknowledgeInboxMessage(id)));
    return NextResponse.json({ ok: true, updated: updated.filter(Boolean) });
  } catch (error) {
    console.error('[api/bridge/messages] Failed to acknowledge messages', { ids, error });
    return NextResponse.json({ ok: false, error: 'Failed to acknowledge messages' }, { status: 500 });
  }
}
