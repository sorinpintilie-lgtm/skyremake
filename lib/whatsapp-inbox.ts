import { getStore } from '@netlify/blobs';

const STORE_NAME = 'whatsapp-inbox';

type DeliveryStatus = 'accepted' | 'sent' | 'delivered' | 'read' | 'failed' | 'unknown';

type InboxMessage = {
  messageId: string;
  direction: 'inbound' | 'outbound';
  contactId: string;
  from: string | null;
  to: string | null;
  contactName: string | null;
  receivedAt: string;
  timestamp: string | null;
  type: string;
  preview: string;
  text: string | null;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  deliveryStatus: DeliveryStatus | null;
  statusUpdatedAt: string | null;
  statusHistory: Array<{
    status: DeliveryStatus;
    timestamp: string | null;
    receivedAt: string;
    errors?: unknown[] | null;
    errorMessage?: string | null;
    errorCode?: number | null;
  }>;
  source: 'whatsapp-business';
  raw: unknown;
};

type ListInboxMessagesOptions = {
  onlyUnacknowledged?: boolean;
  limit?: number;
  contactId?: string;
  direction?: 'inbound' | 'outbound';
};

export function getWhatsappInboxStore() {
  return getStore(STORE_NAME);
}

export async function saveInboxMessage(message: InboxMessage) {
  const store = getWhatsappInboxStore();
  const key = inboxKey(message.direction, message.messageId);
  await store.setJSON(key, message);
}

export async function getInboxMessage(messageId: string): Promise<InboxMessage | null> {
  const store = getWhatsappInboxStore();
  const inbound = await store.get(inboxKey('inbound', messageId), { type: 'json' });
  if (inbound) return inbound as InboxMessage;
  const outbound = await store.get(inboxKey('outbound', messageId), { type: 'json' });
  return (outbound as InboxMessage | null) ?? null;
}

export async function updateOutboundStatus(
  messageId: string,
  statusUpdate: {
    status: DeliveryStatus;
    timestamp: string | null;
    receivedAt: string;
    errors?: unknown[] | null;
    errorMessage?: string | null;
    errorCode?: number | null;
  },
) {
  const current = await getInboxMessage(messageId);
  if (!current || current.direction !== 'outbound') return null;

  const updated: InboxMessage = {
    ...current,
    deliveryStatus: statusUpdate.status,
    statusUpdatedAt: statusUpdate.receivedAt,
    statusHistory: [
      ...(current.statusHistory ?? []),
      {
        status: statusUpdate.status,
        timestamp: statusUpdate.timestamp,
        receivedAt: statusUpdate.receivedAt,
        errors: statusUpdate.errors ?? null,
        errorMessage: statusUpdate.errorMessage ?? null,
        errorCode: statusUpdate.errorCode ?? null,
      },
    ],
  };

  await saveInboxMessage(updated);
  return updated;
}

export async function listInboxMessages(options: ListInboxMessagesOptions = {}) {
  const store = getWhatsappInboxStore();
  const limit = clampLimit(options.limit ?? 100, 1, 5000);
  const wantedConversation = normalizeContactId(options.contactId);
  const direction = options.direction;
  const maxScan = Math.max(limit * 25, options.onlyUnacknowledged ? 2000 : 1000);
  const blobs = await listRelevantInboxBlobs({ direction, maxPerPrefix: maxScan });
  const filtered: InboxMessage[] = [];

  for (const blob of blobs) {
    try {
      const value = await store.get(blob.key, { type: 'json' });
      const row = value as InboxMessage | null;
      if (!row) continue;
      if (direction && row.direction !== direction) continue;
      if (options.onlyUnacknowledged && row.acknowledged === true) continue;
      if (wantedConversation && getConversationKey(row) !== wantedConversation) continue;
      filtered.push(row);
      if (filtered.length >= limit) break;
    } catch (error) {
      console.error('[whatsapp-inbox] Failed to read blob', blob.key, error);
      continue;
    }
  }

  return filtered;
}

export async function listConversationSummaries(limit = 100) {
  const store = getWhatsappInboxStore();
  const maxScan = Math.max(clampLimit(limit, 1, 5000) * 25, 1500);
  const blobs = await listAllInboxBlobs({ maxPerPrefix: maxScan });

  const map = new Map<
    string,
    {
      contactId: string;
      contactName: string | null;
      lastMessageAt: string;
      lastPreview: string;
      unreadCount: number;
      replyCount: number;
      lastDirection: 'inbound' | 'outbound';
    }
  >();

  for (const blob of blobs) {
    try {
      const value = await store.get(blob.key, { type: 'json' });
      const message = value as InboxMessage | null;
      if (!message) continue;

      const key = getConversationKey(message);
      if (!key) continue;

      const current = map.get(key);
      if (!current || current.lastMessageAt < message.receivedAt) {
        map.set(key, {
          contactId: key,
          contactName: message.contactName,
          lastMessageAt: message.receivedAt,
          lastPreview: message.preview,
          unreadCount: message.direction === 'inbound' && !message.acknowledged ? 1 : 0,
          replyCount: message.direction === 'inbound' ? 1 : 0,
          lastDirection: message.direction,
        });
        continue;
      }

      if (!current.contactName && message.contactName) current.contactName = message.contactName;
      if (message.direction === 'inbound' && !message.acknowledged) current.unreadCount += 1;
      if (message.direction === 'inbound') current.replyCount += 1;
    } catch (error) {
      console.error('[whatsapp-inbox] Failed to read conversation blob', blob.key, error);
      continue;
    }
  }

  return Array.from(map.values())
    .sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : -1))
    .slice(0, clampLimit(limit, 1, 5000));
}

async function listAllInboxBlobs(options?: { maxPerPrefix?: number }) {
  const store = getWhatsappInboxStore();
  const maxPerPrefix = options?.maxPerPrefix;
  const [inbound, outbound] = await Promise.all([
    listBlobPrefix(store, 'inbound/', maxPerPrefix),
    listBlobPrefix(store, 'outbound/', maxPerPrefix),
  ]);

  return [...inbound, ...outbound].sort((a, b) => getBlobTimestamp(b) - getBlobTimestamp(a));
}

async function listRelevantInboxBlobs(options?: {
  direction?: 'inbound' | 'outbound';
  maxPerPrefix?: number;
}) {
  const store = getWhatsappInboxStore();
  const maxPerPrefix = options?.maxPerPrefix;

  if (options?.direction === 'inbound') {
    return listBlobPrefix(store, 'inbound/', maxPerPrefix);
  }

  if (options?.direction === 'outbound') {
    return listBlobPrefix(store, 'outbound/', maxPerPrefix);
  }

  return listAllInboxBlobs({ maxPerPrefix });
}

async function listBlobPrefix(store: ReturnType<typeof getWhatsappInboxStore>, prefix: string, maxBlobs?: number) {
  if (!maxBlobs) {
    const result = await store.list({ prefix });
    return result.blobs;
  }

  const blobs: Array<{ etag: string; key: string; uploaded_at?: string; uploadedAt?: string }> = [];
  for await (const page of store.list({ prefix, paginate: true })) {
    blobs.push(...page.blobs);
    if (blobs.length >= maxBlobs) break;
  }
  return blobs.slice(0, maxBlobs);
}

function getBlobTimestamp(blob: unknown) {
  if (!blob || typeof blob !== 'object') return 0;
  const value = blob as { uploaded_at?: string; uploadedAt?: string };
  const raw = value.uploaded_at ?? value.uploadedAt ?? null;
  return raw ? Date.parse(raw) || 0 : 0;
}

export async function acknowledgeInboxMessage(messageId: string) {
  const current = await getInboxMessage(messageId);
  if (!current) return null;

  const updated: InboxMessage = {
    ...current,
    acknowledged: true,
    acknowledgedAt: new Date().toISOString(),
  };

  await saveInboxMessage(updated);
  return updated;
}

export function inboxKey(direction: 'inbound' | 'outbound', messageId: string) {
  return `${direction}/${messageId}.json`;
}

export function normalizeContactId(value: string | null | undefined) {
  return (value ?? '').replace(/\D/g, '');
}

export function getConversationKey(message: Pick<InboxMessage, 'direction' | 'from' | 'to' | 'contactId'>) {
  return message.direction === 'inbound'
    ? normalizeContactId(message.from || message.contactId)
    : normalizeContactId(message.to || message.contactId);
}

function clampLimit(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(Math.trunc(value), min), max);
}

export type { InboxMessage, DeliveryStatus, ListInboxMessagesOptions };
