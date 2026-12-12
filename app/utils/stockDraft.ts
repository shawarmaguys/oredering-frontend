/**
 * Unsent stock counts, kept on the device so a locked phone, a reload or a stray
 * "back" does not lose the numbers already typed in.
 */
export interface StockDraftValues {
  backSecondary: string;
  backBase: string;
  frontSecondary: string;
  frontBase: string;
}

export type StockDraft = Record<string, StockDraftValues>;

const keyFor = (recordId: string) => `sg_stock_draft_${recordId}`;

export function readStockDraft(recordId: string): StockDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(keyFor(recordId));
    return raw ? (JSON.parse(raw) as StockDraft) : null;
  } catch {
    return null;
  }
}

export function writeStockDraft(recordId: string, draft: StockDraft) {
  try {
    localStorage.setItem(keyFor(recordId), JSON.stringify(draft));
  } catch {
    // Local persistence is best-effort
  }
}

export function clearStockDraft(recordId: string) {
  try {
    localStorage.removeItem(keyFor(recordId));
  } catch {
    // Local persistence is best-effort
  }
}
