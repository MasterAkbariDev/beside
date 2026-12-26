import { PairAlert, PartnerMessage } from '../../types/domain';

const DEDUP_WINDOW_MS = 5 * 60_000;

function normalizeText(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Identifies alerts that are actually chat messages / self-sent quick check-ins
 * which belong in the Chat tab, NOT in the Alerts feed.
 */
export function isChatLikeAlert(
  alert: PairAlert,
  opts?: { partnerName?: string; partnerMessages?: PartnerMessage[] },
): boolean {
  const titleNorm = normalizeText(alert.title);
  const descNorm = normalizeText(alert.description);

  // Self-sent check-in echo pushed locally by older sendQuickCheckIn builds
  if (alert.category === 'check_in' && titleNorm.startsWith('you sent:')) {
    return true;
  }

  // Legacy native notifications where showPartnerEventNotification stored chat messages as status alerts
  if (alert.category === 'status') {
    const partnerNorm = normalizeText(opts?.partnerName);
    if (partnerNorm && titleNorm === partnerNorm && descNorm.length > 0) {
      return true;
    }
    if (opts?.partnerMessages && descNorm.length > 0) {
      const alertMs = Date.parse(alert.timestamp);
      const matchesChat = opts.partnerMessages.some((m) => {
        if (m.sender !== 'partner') return false;
        if (normalizeText(m.text) !== descNorm) return false;
        const msgMs = Date.parse(m.timestamp);
        if (Number.isFinite(alertMs) && Number.isFinite(msgMs)) {
          return Math.abs(alertMs - msgMs) <= 10 * 60_000;
        }
        return true;
      });
      if (matchesChat) return true;
    }
  }

  return false;
}

/**
 * Deduplicates alerts by ID and by (category, normalized title, normalized description)
 * within a 5-minute window so repeated SSE/native sync cycles never show duplicate cards.
 * Keeps the newest entry (or preserves read status if any duplicate was already read).
 */
export function deduplicateAlerts(
  alerts: PairAlert[],
  opts?: { partnerName?: string; partnerMessages?: PartnerMessage[]; excludeChat?: boolean },
): PairAlert[] {
  const sorted = [...alerts].sort(
    (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0),
  );
  const seenIds = new Set<string>();
  const kept: PairAlert[] = [];
  const lastSeenByKey = new Map<string, { ms: number; idx: number }>();

  for (const alert of sorted) {
    if (!alert.id || seenIds.has(alert.id)) continue;
    seenIds.add(alert.id);

    if (opts?.excludeChat && isChatLikeAlert(alert, opts)) {
      continue;
    }

    const ms = Date.parse(alert.timestamp) || 0;
    const key = `${alert.category}|${normalizeText(alert.title)}|${normalizeText(alert.description)}`;
    const prev = lastSeenByKey.get(key);
    if (prev && Math.abs(prev.ms - ms) <= DEDUP_WINDOW_MS) {
      if (alert.isRead && !kept[prev.idx].isRead) {
        kept[prev.idx] = { ...kept[prev.idx], isRead: true };
      }
      continue;
    }
    lastSeenByKey.set(key, { ms, idx: kept.length });
    kept.push(alert);
  }

  return kept;
}
