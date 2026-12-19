import { getMobileApiBaseUrl } from './driveClient';
import { supabase } from './supabase';

export interface MobileBackupRunSummary {
  id?: number;
  status?: string;
  conclusion?: string | null;
  createdAt?: string;
  updatedAt?: string;
  event?: string;
}

export interface MobileBackupStatusResult {
  configured: boolean;
  repo: string;
  latestRun: MobileBackupRunSummary | null;
}

export interface MobileBackupTriggerResult {
  triggered: boolean;
  message: string;
}

async function getMobileBearerToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Your session expired. Please sign in again.');
  }
  return token;
}

export async function fetchMobileBackupStatus(): Promise<MobileBackupStatusResult> {
  const token = await getMobileBearerToken();
  const response = await fetch(`${getMobileApiBaseUrl()}/api/backup/trigger`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Could not load backup status.');
  }
  return payload as MobileBackupStatusResult;
}

export async function triggerMobileManualBackup(): Promise<MobileBackupTriggerResult> {
  const token = await getMobileBearerToken();
  const response = await fetch(`${getMobileApiBaseUrl()}/api/backup/trigger`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Could not trigger backup.');
  }
  return payload as MobileBackupTriggerResult;
}
