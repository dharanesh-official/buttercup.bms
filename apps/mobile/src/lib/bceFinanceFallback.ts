import { FinanceAccountType, normalizeFinanceAccountType } from '@buttercup/shared';
import * as FileSystem from 'expo-file-system';

const TX_ACCOUNT_FALLBACK_FILE = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}buttercup_bce_tx_account_fallback.json`
  : null;

const OPENING_BALANCES_FALLBACK_FILE = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}buttercup_bce_opening_balances_fallback.json`
  : null;

export async function readMobileTxAccountMap(): Promise<Record<string, FinanceAccountType>> {
  if (!TX_ACCOUNT_FALLBACK_FILE) return {};
  try {
    const info = await FileSystem.getInfoAsync(TX_ACCOUNT_FALLBACK_FILE);
    if (!info.exists) return {};
    const raw = await FileSystem.readAsStringAsync(TX_ACCOUNT_FALLBACK_FILE);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function saveMobileTxAccount(
  txId: string,
  accountType: FinanceAccountType
): Promise<void> {
  if (!TX_ACCOUNT_FALLBACK_FILE) return;
  try {
    const map = await readMobileTxAccountMap();
    map[txId] = normalizeFinanceAccountType(accountType);
    await FileSystem.writeAsStringAsync(TX_ACCOUNT_FALLBACK_FILE, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export async function readMobileOpeningBalances(): Promise<{ bank: number; cash: number } | null> {
  if (!OPENING_BALANCES_FALLBACK_FILE) return null;
  try {
    const info = await FileSystem.getInfoAsync(OPENING_BALANCES_FALLBACK_FILE);
    if (!info.exists) return null;
    const raw = await FileSystem.readAsStringAsync(OPENING_BALANCES_FALLBACK_FILE);
    const parsed = JSON.parse(raw);
    return {
      bank: Number(parsed?.bank) || 0,
      cash: Number(parsed?.cash) || 0
    };
  } catch {
    return null;
  }
}

export async function saveMobileOpeningBalances(balances: { bank: number; cash: number }): Promise<void> {
  if (!OPENING_BALANCES_FALLBACK_FILE) return;
  try {
    await FileSystem.writeAsStringAsync(
      OPENING_BALANCES_FALLBACK_FILE,
      JSON.stringify({
        bank: Number(balances.bank) || 0,
        cash: Number(balances.cash) || 0
      })
    );
  } catch {
    // ignore storage errors
  }
}
