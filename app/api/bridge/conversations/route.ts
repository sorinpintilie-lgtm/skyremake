import { NextResponse } from 'next/server';
import { isDashboardAuthenticated } from '@/lib/dashboard-auth';
import { listConversationSummaries } from '@/lib/whatsapp-inbox';

export const runtime = 'nodejs';

export async function GET() {
  if (!(await isDashboardAuthenticated())) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const items = await listConversationSummaries(100);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    console.error('[api/bridge/conversations] Failed to load conversation summaries', error);
    return NextResponse.json({ ok: false, error: 'Failed to load conversations' }, { status: 500 });
  }
}
