import { FinanceAccountType, normalizeFinanceAccountType } from '@buttercup/shared';

const TX_ACCOUNT_FALLBACK_KEY = 'buttercup_bce_tx_account_fallback';
const OPENING_BALANCES_FALLBACK_KEY = 'buttercup_bce_opening_balances_fallback';

function readTxAccountMap(): Record<string, FinanceAccountType> {
  try {
    const raw = localStorage.getItem(TX_ACCOUNT_FALLBACK_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getFallbackTxAccount(txId: string): FinanceAccountType | undefined {
  const map = readTxAccountMap();
  const val = map[txId];
  return val === 'BANK' || val === 'CASH' ? val : undefined;
}

export function saveFallbackTxAccount(txId: string, accountType: FinanceAccountType): void {
  try {
    const map = readTxAccountMap();
    map[txId] = normalizeFinanceAccountType(accountType);
    localStorage.setItem(TX_ACCOUNT_FALLBACK_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function readFallbackOpeningBalances(): { bank: number; cash: number } | null {
  try {
    const raw = localStorage.getItem(OPENING_BALANCES_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      bank: Number(parsed?.bank) || 0,
      cash: Number(parsed?.cash) || 0
    };
  } catch {
    return null;
  }
}

export function saveFallbackOpeningBalances(balances: { bank: number; cash: number }): void {
  try {
    localStorage.setItem(
      OPENING_BALANCES_FALLBACK_KEY,
      JSON.stringify({
        bank: Number(balances.bank) || 0,
        cash: Number(balances.cash) || 0
      })
    );
  } catch {
    // ignore storage errors
  }
}
