import { EventPaymentStatus, getEventPaymentStatus } from '@buttercup/shared';

const PAYMENT_FALLBACK_KEY = 'buttercup_event_payment_status_fallback';

function readPaymentFallbackMap(): Record<string, EventPaymentStatus> {
  try {
    const raw = localStorage.getItem(PAYMENT_FALLBACK_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getFallbackPaymentStatus(eventId: string): EventPaymentStatus | undefined {
  const map = readPaymentFallbackMap();
  const val = map[eventId];
  return val === 'Completed' || val === 'Pending' ? val : undefined;
}

export function saveFallbackPaymentStatus(eventId: string, status: EventPaymentStatus): void {
  try {
    const map = readPaymentFallbackMap();
    map[eventId] = status;
    localStorage.setItem(PAYMENT_FALLBACK_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function resolveEventPaymentStatus(ev?: { id?: string; payment_status?: string | null; status?: string | null } | null): EventPaymentStatus {
  if (!ev) return 'Pending';
  if (ev.payment_status === 'Completed' || ev.payment_status === 'Pending') {
    return ev.payment_status;
  }
  if (ev.id) {
    const fallback = getFallbackPaymentStatus(ev.id);
    if (fallback) return fallback;
  }
  return getEventPaymentStatus(ev);
}
