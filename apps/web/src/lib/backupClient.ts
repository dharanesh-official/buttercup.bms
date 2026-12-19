import { getWebApiBaseUrl } from './driveClient';
import { supabase } from './supabase';

export interface BackupRunSummary {
  id?: number;
  status?: string;
  conclusion?: string | null;
  createdAt?: string;
  updatedAt?: string;
  event?: string;
}

export interface BackupStatusResult {
  configured: boolean;
  repo: string;
  latestRun: BackupRunSummary | null;
}

export interface BackupTriggerResult {
  triggered: boolean;
  message: string;
}

async function getBearerToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Your session expired. Please sign in again.');
  }
  return token;
}

export async function fetchBackupStatus(): Promise<BackupStatusResult> {
  const token = await getBearerToken();
  const response = await fetch(`${getWebApiBaseUrl()}/api/backup/trigger`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Could not load backup status.');
  }
  return payload as BackupStatusResult;
}

export async function triggerManualBackup(): Promise<BackupTriggerResult> {
  const token = await getBearerToken();
  const response = await fetch(`${getWebApiBaseUrl()}/api/backup/trigger`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Could not trigger backup.');
  }
  return payload as BackupTriggerResult;
}
