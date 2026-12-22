"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Message = {
  messageId: string;
  direction: 'inbound' | 'outbound';
  contactId: string;
  from: string | null;
  to: string | null;
  contactName: string | null;
  receivedAt: string;
  preview: string;
  text: string | null;
  acknowledged: boolean;
  deliveryStatus?: 'accepted' | 'sent' | 'delivered' | 'read' | 'failed' | 'unknown' | null;
  statusUpdatedAt?: string | null;
  statusHistory?: Array<{
    status: 'accepted' | 'sent' | 'delivered' | 'read' | 'failed' | 'unknown';
    timestamp: string | null;
    receivedAt: string;
    errorMessage?: string | null;
    errorCode?: number | null;
  }>;
};

type Conversation = {
  contactId: string;
  contactName: string | null;
  lastMessageAt: string;
  lastPreview: string;
  unreadCount: number;
  replyCount: number;
  lastDirection: 'inbound' | 'outbound';
};

type ConversationFilter = 'all' | 'replies' | 'unread';
type MessageFilter = 'all' | 'inbound' | 'outbound';

function normalizeContactId(value: string | null | undefined) {
  return (value ?? '').replace(/\D/g, '');
}

function mergeMessages(existing: Message[], incoming: Message[]): Message[] {
  const byId = new Map(existing.map((item) => [item.messageId, item]));
  for (const message of incoming) byId.set(message.messageId, message);
  return Array.from(byId.values()).sort((a, b) => (a.receivedAt > b.receivedAt ? 1 : -1));
}

function getLatestTimestamp(items: Message[]): string | null {
  if (!items.length) return null;
  let latest = items[0].receivedAt;
  for (let i = 1; i < items.length; i++) {
    if (items[i].receivedAt > latest) latest = items[i].receivedAt;
  }
  return latest;
}

function matchesConversationFilter(item: Conversation, filter: ConversationFilter) {
  if (filter === 'replies') return item.replyCount > 0;
  if (filter === 'unread') return item.unreadCount > 0;
  return true;
}

function matchesSearch(item: Conversation, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.contactName ?? '', item.contactId, item.lastPreview].join(' ').toLowerCase().includes(q);
}

export default function BridgeDashboard() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [draft, setDraft] = useState('');
  const [manualTo, setManualTo] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [query, setQuery] = useState('');
  const [conversationFilter, setConversationFilter] = useState<ConversationFilter>('all');
  const [messageFilter, setMessageFilter] = useState<MessageFilter>('all');
  const latestRef = useRef<string | null>(null);

  const loadConversations = useCallback(async () => {
    try {
      setLoadingConversations(true);
      setLoadError('');
      const res = await fetch('/api/bridge/conversations', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data?.error || `Load failed (${res.status})`);
      const items = Array.isArray(data.items) ? (data.items as Conversation[]) : [];
      setConversations(items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Nu am putut încărca conversațiile.');
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  const loadMessages = useCallback(async (contactId: string) => {
    const normalized = normalizeContactId(contactId);
    if (!normalized) {
      setMessages([]);
      latestRef.current = null;
      return;
    }

    try {
      setLoadingMessages(true);
      setLoadError('');
      const res = await fetch(`/api/bridge/messages?contactId=${encodeURIComponent(normalized)}&limit=1000`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data?.error || `Load failed (${res.status})`);
      const items = Array.isArray(data.items) ? (data.items as Message[]) : [];
      setMessages(items);
      latestRef.current = getLatestTimestamp(items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Nu am putut încărca mesajele.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const loadDelta = useCallback(async () => {
    const normalized = normalizeContactId(selected);
    if (!normalized) return;
    const since = latestRef.current;
    const url = new URL('/api/bridge/delta', window.location.origin);
    url.searchParams.set('contactId', normalized);
    if (since) url.searchParams.set('since', since);

    try {
      const res = await fetch(url.toString(), { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) return;
      const incoming = Array.isArray(data.items) ? (data.items as Message[]) : [];
      if (!incoming.length) return;
      setMessages((prev) => mergeMessages(prev, incoming));
      setConversations((prev) =>
        prev.map((item) =>
          item.contactId === normalized
            ? {
                ...item,
                lastMessageAt: incoming[incoming.length - 1]?.receivedAt ?? item.lastMessageAt,
                lastPreview: incoming[incoming.length - 1]?.preview ?? item.lastPreview,
                unreadCount: item.unreadCount + incoming.filter((m) => m.direction === 'inbound' && !m.acknowledged).length,
                replyCount: item.replyCount + incoming.filter((m) => m.direction === 'inbound').length,
              }
            : item,
        ),
      );
      latestRef.current = getLatestTimestamp(incoming) ?? latestRef.current;
    } catch {
      // silent polling failure
    }
  }, [selected]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    // Poll every 3s only while the tab is visible; a dashboard left open in a background
    // tab would otherwise call the server ~1,200 times an hour.
    let id: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (id === null) id = setInterval(() => void loadDelta(), 3000);
    };
    const stop = () => {
      if (id !== null) clearInterval(id);
      id = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadDelta();
        start();
      } else {
        stop();
      }
    };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadDelta]);

  const filteredConversations = useMemo(
    () => conversations.filter((item) => matchesConversationFilter(item, conversationFilter) && matchesSearch(item, query)),
    [conversations, conversationFilter, query],
  );

  const normalizedSelected = useMemo(() => normalizeContactId(selected), [selected]);
  const selectedConversation = useMemo(
    () => filteredConversations.find((item) => item.contactId === normalizedSelected)
      ?? conversations.find((item) => item.contactId === normalizedSelected)
      ?? null,
    [filteredConversations, conversations, normalizedSelected],
  );

  const filteredMessages = useMemo(() => {
    if (messageFilter === 'inbound') return messages.filter((item) => item.direction === 'inbound');
    if (messageFilter === 'outbound') return messages.filter((item) => item.direction === 'outbound');
    return messages;
  }, [messages, messageFilter]);

  useEffect(() => {
    if (!filteredConversations.length) {
      setSelected('');
      setMessages([]);
      latestRef.current = null;
      return;
    }

    const selectedExists = filteredConversations.some((item) => item.contactId === normalizedSelected);
    if (selectedExists) return;

    const firstId = filteredConversations[0].contactId;
    if (firstId) setSelected(firstId);
  }, [filteredConversations, normalizedSelected]);

  useEffect(() => {
    if (!normalizedSelected) return;
    void loadMessages(normalizedSelected);
  }, [normalizedSelected, loadMessages]);

  useEffect(() => {
    const unacked = filteredMessages.filter((item) => item.direction === 'inbound' && !item.acknowledged).map((item) => item.messageId);
    if (!unacked.length) return;
    const initial = setTimeout(() => {
      void fetch('/api/bridge/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageIds: unacked }),
      }).then(() => {
        setMessages((prev) => prev.map((item) => (unacked.includes(item.messageId) ? { ...item, acknowledged: true } : item)));
        setConversations((prev) => prev.map((item) => (item.contactId === normalizedSelected ? { ...item, unreadCount: 0 } : item)));
      });
    }, 0);
    return () => clearTimeout(initial);
  }, [filteredMessages, normalizedSelected]);

  async function sendMessage() {
    const selectedId = normalizedSelected;
    const contactName = selectedConversation?.contactName;
    const to = selectedId || normalizeContactId(manualTo);
    const text = draft.trim();
    if (!to || !text) return;

    const targetLabel = contactName ? `${contactName} (+${to})` : `+${to}`;
    if (!selectedId) {
      setError(`Se trimite către: ${targetLabel}. Confirmă manual că e corect.`);
      return;
    }

    setSending(true);
    setError('');
    try {
      const res = await fetch('/api/bridge/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, text }),
      });
      const data = await res.json().catch(() => ({}));
      setSending(false);
      if (!res.ok || !data.ok) {
        setError(data?.details?.error?.message || data?.error || 'Mesajul nu a putut fi trimis.');
        return;
      }
      setDraft('');
      await loadMessages(selectedId);
      await loadConversations();
    } catch (err) {
      setSending(false);
      setError(err instanceof Error ? err.message : 'Unknown send error');
    }
  }

  async function logout() {
    await fetch('/api/bridge/logout', { method: 'POST' });
    window.location.reload();
  }

  return (
    <div className="min-h-screen bg-[#05070d] text-white">
      <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        <div className="mb-4 flex items-center justify-between rounded-[24px] border border-white/10 bg-white/[0.03] px-5 py-4 backdrop-blur-xl">
          <div>
            <div className="text-[11px] uppercase tracking-[0.24em] text-white/45">Hidden inbox</div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">WhatsApp Bridge</h1>
            <div className="mt-1 text-xs text-white/45">
              {filteredConversations.length} conversații vizibile · {messages.length} mesaje în conversația activă · live 3s
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => { void loadConversations(); if (normalizedSelected) void loadMessages(normalizedSelected); }} className="rounded-full border border-white/15 bg-white/[0.04] px-4 py-2 text-sm text-white/80 hover:bg-white/[0.1]">Refresh</button>
            <button onClick={logout} className="rounded-full border border-white/15 bg-white/[0.04] px-4 py-2 text-sm text-white/80 hover:bg-white/[0.1]">Logout</button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <aside className="rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.02))] p-3 backdrop-blur-xl">
            <div className="mb-3 px-2 text-xs uppercase tracking-[0.22em] text-white/45">Conversații</div>
            <div className="mb-3 grid gap-2 px-2">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Caută după nume, telefon, ultim mesaj..." className="rounded-2xl border border-white/12 bg-black/25 px-4 py-3 text-sm text-white placeholder:text-white/35 outline-none" />
              <div className="flex flex-wrap gap-2">
                {([
                  ['all', 'Toate'],
                  ['replies', 'Doar replies'],
                  ['unread', 'Doar unread'],
                ] as const).map(([value, label]) => (
                  <button key={value} onClick={() => setConversationFilter(value)} className={`rounded-full px-3 py-1.5 text-xs ${conversationFilter === value ? 'bg-white text-black' : 'border border-white/12 bg-white/[0.04] text-white/70'}`}>{label}</button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              {loadingConversations ? <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4 text-sm text-white/55">Se încarcă conversațiile...</div> : null}
              {loadError ? <div className="rounded-2xl border border-red-400/20 bg-red-500/10 p-4 text-sm text-red-200">{loadError}</div> : null}
              {!loadingConversations && !loadError && !filteredConversations.length ? <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4 text-sm text-white/55">Nu am găsit conversații pentru filtrul curent.</div> : null}
              {filteredConversations.map((item) => (
                <button key={item.contactId} onClick={() => setSelected(item.contactId)} className={`w-full rounded-2xl border p-3 text-left transition ${normalizedSelected === item.contactId ? 'border-white/28 bg-white/[0.08]' : 'border-white/8 bg-white/[0.03] hover:bg-white/[0.05]'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-white">{item.contactName || `+${item.contactId}`}</div>
                      <div className="mt-1 text-xs text-white/42">+{item.contactId}</div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {item.unreadCount > 0 ? <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-black">{item.unreadCount}</span> : null}
                      {item.replyCount > 0 ? <span className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] text-white/65">{item.replyCount} replies</span> : null}
                    </div>
                  </div>
                  <div className="mt-2 line-clamp-2 text-sm text-white/62">{item.lastPreview}</div>
                </button>
              ))}
            </div>
          </aside>

          <section className="rounded-[28px] border border-white/10 bg-[radial-gradient(90%_120%_at_10%_0%,rgba(255,255,255,0.08),rgba(255,255,255,0.02)_44%,rgba(0,0,0,0.4))] p-4 backdrop-blur-xl">
            <div className="mb-4 flex items-center justify-between border-b border-white/8 pb-3">
              <div>
                <div className="text-[11px] uppercase tracking-[0.22em] text-white/45">Conversație activă</div>
                <div className="mt-1 text-lg font-semibold">{selectedConversation?.contactName || (selected ? `+${selected}` : 'Selectează o conversație')}</div>
                {selectedConversation ? <div className="mt-1 text-xs text-white/45">+{selectedConversation.contactId}</div> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {([
                  ['all', 'Toate'],
                  ['inbound', 'Replies'],
                  ['outbound', 'Trimise'],
                ] as const).map(([value, label]) => (
                  <button key={value} onClick={() => setMessageFilter(value)} className={`rounded-full px-3 py-1.5 text-xs ${messageFilter === value ? 'bg-white text-black' : 'border border-white/12 bg-white/[0.04] text-white/70'}`}>{label}</button>
                ))}
              </div>
            </div>

            <div className="mb-4 h-[52vh] overflow-y-auto rounded-[24px] border border-white/8 bg-black/20 p-3">
              <div className="space-y-3">
                {loadingMessages ? <div className="text-sm text-white/45">Se încarcă mesajele...</div> : null}
                {filteredMessages.map((message) => {
                  const lastStatus = message.statusHistory?.[message.statusHistory.length - 1] ?? null;
                  const failureReason = message.deliveryStatus === 'failed' ? lastStatus?.errorMessage || (lastStatus?.errorCode ? `Error ${lastStatus.errorCode}` : 'Unknown failure') : null;
                  return (
                    <div key={message.messageId} className={`flex ${message.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${message.direction === 'outbound' ? 'bg-white text-black' : 'border border-white/10 bg-white/[0.04] text-white'}`}>
                        <div className="whitespace-pre-wrap break-words">{message.text || message.preview}</div>
                        <div className={`mt-2 text-[11px] ${message.direction === 'outbound' ? 'text-black/55' : 'text-white/42'}`}>
                          {new Date(message.receivedAt).toLocaleString('ro-RO')}{message.direction === 'outbound' && message.deliveryStatus ? ` · ${message.deliveryStatus}` : ''}
                        </div>
                        {failureReason ? <div className="mt-1 text-[11px] text-red-500">{failureReason}</div> : null}
                      </div>
                    </div>
                  );
                })}
                {!loadingMessages && !filteredMessages.length ? <div className="text-sm text-white/45">Nu există mesaje pentru filtrul curent în această conversație.</div> : null}
                {!!filteredMessages.length ? <div className="pt-2 text-center text-[11px] uppercase tracking-[0.18em] text-white/28">{filteredMessages.length} mesaje încărcate</div> : null}
              </div>
            </div>

            <div className="grid gap-3 rounded-[24px] border border-white/8 bg-white/[0.03] p-4">
              {!selectedConversation ? <input value={manualTo} onChange={(e) => setManualTo(e.target.value)} placeholder="Număr (ex: 4077...)" className="rounded-2xl border border-white/12 bg-black/25 px-4 py-3 text-sm text-white placeholder:text-white/35 outline-none" /> : null}
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} placeholder="Scrie mesajul aici..." className="resize-none rounded-2xl border border-white/12 bg-black/25 px-4 py-3 text-sm text-white placeholder:text-white/35 outline-none" />
              <div className="flex items-center justify-between gap-3">
                {error ? <div className="max-w-[70%] text-sm text-red-300">{error}</div> : <div className="text-xs uppercase tracking-[0.18em] text-white/36">Live 3s · lazy load pe conversație · filtre replies/unread/search</div>}
                <button onClick={sendMessage} disabled={sending} className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-50">{sending ? 'Se trimite...' : 'Trimite mesajul'}</button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
