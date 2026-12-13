import { EventPaymentStatus, getEventPaymentStatus } from '@buttercup/shared';
import * as FileSystem from 'expo-file-system';

const PAYMENT_FALLBACK_FILE = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}buttercup_event_payment_status_fallback.json`
  : null;

export async function readMobilePaymentStatusMap(): Promise<Record<string, EventPaymentStatus>> {
  if (!PAYMENT_FALLBACK_FILE) return {};
  try {
    const info = await FileSystem.getInfoAsync(PAYMENT_FALLBACK_FILE);
    if (!info.exists) return {};
    const raw = await FileSystem.readAsStringAsync(PAYMENT_FALLBACK_FILE);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function saveMobileFallbackPaymentStatus(
  eventId: string,
  status: EventPaymentStatus
): Promise<void> {
  if (!PAYMENT_FALLBACK_FILE) return;
  try {
    const map = await readMobilePaymentStatusMap();
    map[eventId] = status;
    await FileSystem.writeAsStringAsync(PAYMENT_FALLBACK_FILE, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function resolveMobileEventPaymentStatus(
  ev: { id?: string; payment_status?: string | null; status?: string | null } | null | undefined,
  fallbackMap: Record<string, EventPaymentStatus> = {}
): EventPaymentStatus {
  if (!ev) return 'Pending';
  if (ev.payment_status === 'Completed' || ev.payment_status === 'Pending') {
    return ev.payment_status;
  }
  if (ev.id && fallbackMap[ev.id]) {
    return fallbackMap[ev.id];
  }
  return getEventPaymentStatus(ev);
}
