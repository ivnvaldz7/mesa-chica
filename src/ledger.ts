export type EntryKind = 'expense' | 'income' | 'transfer';
export type AccountKind = 'efectivo' | 'banco' | 'billetera';
export type HouseholdAccount = {
  id: string;
  name: string;
  kind: AccountKind;
  balanceCents: number;
  institution?: string;
};
export type EntryRevision = {
  amountCents: number;
  concept: string;
  reason: string;
  author: string;
  changedAt: string;
};
export type LedgerEntry = {
  id: string;
  kind: EntryKind;
  amountCents: number;
  concept: string;
  accountId: string;
  author: string;
  createdAt: string;
  revision?: EntryRevision;
  source?: string;
  transferToAccountId?: string;
  deletedAt?: string;
  deletedBy?: string;
  deletionReason?: string;
  revisions?: EntryRevision[];
  cardLabel?: string;
  usdAmountCents?: number;
  arsPerUsdCents?: number;
  taxPercent?: number;
  ivaPercent?: number;
  creditCardPurchase?: boolean;
  cardCommitmentId?: string;
  cardCycle?: string;
};
export type EntryAuditEvent = { id: string; entryId: string; action: 'created' | 'edited' | 'deleted' | 'transferred' | 'paid' | 'unpaid'; author: string; at: string; reason?: string; snapshot: Pick<LedgerEntry, 'concept' | 'kind' | 'amountCents' | 'accountId'> };
export type CommitmentPayment = { commitmentId: string; cycle: string; amountCents: number; paid: boolean; paidAt?: string; paidBy?: string; entryId?: string };
export type OpeningBalance = {
  id: string;
  amountCents: number;
  concept: string;
  accountId: string;
  author: string;
  createdAt: string;
  settledCents?: number;
  revision?: EntryRevision;
};
export type OpeningReconciliation = {
  id: string;
  amountCents: number;
  accountId: string;
  author: string;
  createdAt: string;
  reason?: string;
};
export type HouseholdState = {
  version: 1;
  householdName: string;
  activeMember: string;
  accounts: HouseholdAccount[];
  openingBalances: OpeningBalance[];
  openingReconciliations?: OpeningReconciliation[];
  entries: LedgerEntry[];
  commitments?: Commitment[];
  commitmentAdjustments?: CommitmentAdjustment[];
  auditEvents?: EntryAuditEvent[];
  commitmentPayments?: CommitmentPayment[];
  exchangeRate?: { arsPerUsdCents: number; date: string; source: string };
  setupCompleted?: boolean;
};
export type CommitmentAdjustment = { id: string; commitmentId: string; cycle: string; amountCents: number; reason: string; author: string; createdAt: string };
export type Commitment = {
  id: string;
  name: string;
  amountCents: number;
  dayOfMonth: number;
  category: string;
  currency?: 'ARS' | 'USD';
  usdAmountCents?: number;
  arsPerUsdCents?: number;
  taxPercent?: number;
  ivaPercent?: number;
  note?: string;
  participants?: string[];
  payoutOrder?: string[];
  startsOn?: string;
};

const STORAGE_KEY = 'mesa-chica-pilot-household-v3';
const BALANCE_TOLERANCE_CENTS = 1;
const initialState: HouseholdState = {
  version: 1,
  householdName: 'Mi hogar',
  activeMember: 'Invitado',
  accounts: [
    { id: 'bank', name: 'Cuenta común', kind: 'banco', institution: 'Banco Provincia', balanceCents: 0 },
    { id: 'wallet', name: 'Billetera familiar', kind: 'billetera', balanceCents: 0 },
    { id: 'cash', name: 'Efectivo', kind: 'efectivo', balanceCents: 0 },
  ],
  openingBalances: [],
  openingReconciliations: [],
  entries: [],
  commitments: [],
  commitmentAdjustments: [],
  auditEvents: [],
  commitmentPayments: [],
};
function isHouseholdState(value: unknown): value is HouseholdState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<HouseholdState>;
  return (
    state.version === 1 &&
    typeof state.householdName === 'string' &&
    typeof state.activeMember === 'string' &&
    Array.isArray(state.accounts) &&
    (state.openingBalances === undefined || Array.isArray(state.openingBalances)) &&
    (state.openingReconciliations === undefined || Array.isArray(state.openingReconciliations)) &&
    Array.isArray(state.entries)
  );
}

function readLocalState(): HouseholdState {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      const fresh = structuredClone(initialState);
      writeLocalState(fresh);
      return fresh;
    }
      const parsed: unknown = JSON.parse(stored);
    if (isHouseholdState(parsed)) {
      const sampleEntryIds = new Set(['sample-market', 'sample-honorarium', 'sample-greengrocer', 'sample-pharmacy']);
      const entries = parsed.entries.filter((entry) => !sampleEntryIds.has(entry.id));
      const commitments = (parsed.commitments ?? []).filter((item) => item.id !== 'school' && item.id !== 'visa');
      const commitmentIds = new Set(commitments.map((item) => item.id));
      const migrated: HouseholdState = {
      ...parsed,
      accounts: parsed.accounts.map((account) => ({
        ...account,
        institution: account.id === 'bank' ? account.institution ?? 'Banco Provincia' : account.institution,
        balanceCents: entries.filter((entry) => !entry.deletedAt).reduce((sum, entry) => {
          if (entry.deletedAt || entry.creditCardPurchase) return sum;
          if (entry.kind === 'transfer') return sum + (entry.accountId === account.id ? -entry.amountCents : entry.transferToAccountId === account.id ? entry.amountCents : 0);
          return sum + (entry.accountId === account.id ? (entry.kind === 'income' ? entry.amountCents : -entry.amountCents) : 0);
        }, 0),
      })),
      openingBalances: [],
      openingReconciliations: [],
      entries,
      commitments,
      commitmentAdjustments: (parsed.commitmentAdjustments ?? []).filter((item) => commitmentIds.has(item.commitmentId)),
    };
      writeLocalState(migrated);
      return migrated;
    }
  } catch {
    // Keep the app usable if browser storage is disabled or the stored value is corrupt.
  }
  return structuredClone(initialState);
}

function writeLocalState(state: HouseholdState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // State remains in memory until the current page closes.
  }
}

export const persistHouseholdState = writeLocalState;

export const getInitialState = () => readLocalState();

export function getEmptyHouseholdState(householdName = 'Mi hogar', activeMember = 'Invitado'): HouseholdState {
  return { ...structuredClone(initialState), householdName, activeMember };
}

export function saveCommitments(state: HouseholdState, commitments: Commitment[]) {
  const next = { ...state, commitments };
  writeLocalState(next);
  return next;
}

export function saveCommitmentAdjustment(state: HouseholdState, input: Omit<CommitmentAdjustment, 'id' | 'author' | 'createdAt'>) {
  const next = { ...state, commitmentAdjustments: [...(state.commitmentAdjustments ?? []), { ...input, id: crypto.randomUUID(), author: state.activeMember, createdAt: new Date().toISOString() }] };
  writeLocalState(next);
  return next;
}

export function setCommitmentPaid(state: HouseholdState, commitmentId: string, cycle: string, paid: boolean, amountCents: number, accountId = state.accounts[0]?.id ?? '') {
  const at = new Date().toISOString();
  const existing = (state.commitmentPayments ?? []).find((item) => item.commitmentId === commitmentId && item.cycle === cycle);
  let base = state;
  let entryId = existing?.entryId;
  if (paid) {
    const entry = recordEntry(state, { kind: 'expense', amountCents, concept: `Pago: ${state.commitments?.find((item) => item.id === commitmentId)?.name ?? 'Compromiso'}`, accountId });
    base = entry;
    entryId = entry.entries[0]?.id;
  } else if (existing?.entryId) {
    const entry = base.entries.find((item) => item.id === existing.entryId && !item.deletedAt);
    if (entry) {
      base = { ...base, accounts: base.accounts.map((account) => account.id === entry.accountId ? { ...account, balanceCents: account.balanceCents + entry.amountCents } : account), entries: base.entries.map((item) => item.id === entry.id ? { ...item, deletedAt: at, deletedBy: state.activeMember, deletionReason: 'Se reabrió el pago mensual' } : item) };
    }
  }
  const payment: CommitmentPayment = { commitmentId, cycle, amountCents, paid, paidAt: paid ? at : undefined, paidBy: paid ? state.activeMember : undefined, entryId: paid ? entryId : undefined };
  const next = {
    ...base,
    commitmentPayments: [...(base.commitmentPayments ?? []).filter((item) => item !== existing), payment],
    auditEvents: [...(base.auditEvents ?? []), { id: crypto.randomUUID(), entryId: commitmentId, action: paid ? 'paid' as const : 'unpaid' as const, author: state.activeMember, at, snapshot: { concept: state.commitments?.find((item) => item.id === commitmentId)?.name ?? 'Pago', kind: 'expense' as const, amountCents, accountId } }],
  };
  writeLocalState(next);
  return next;
}

export function totalBalanceCents(state: HouseholdState) {
  return state.accounts.reduce((total, account) => total + account.balanceCents, 0);
}

export function recordEntry(
  state: HouseholdState,
  input: { kind: 'expense' | 'income'; amountCents: number; concept: string; accountId: string; source?: string; cardLabel?: string; usdAmountCents?: number; arsPerUsdCents?: number; taxPercent?: number; ivaPercent?: number; creditCardPurchase?: boolean; cardCommitmentId?: string; cardCycle?: string },
): HouseholdState {
  const concept = input.concept.trim();
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('Ingresá un importe mayor que cero.');
  }
  if (!concept) throw new Error('Escribí el concepto del movimiento.');
  const account = state.accounts.find((candidate) => candidate.id === input.accountId);
  if (!account) throw new Error('Elegí dónde entró o salió la plata.');

  const signedAmount = input.kind === 'income' ? input.amountCents : -input.amountCents;
  const at = new Date().toISOString();
  const entry: LedgerEntry = {
    id: crypto.randomUUID(), kind: input.kind, amountCents: input.amountCents, concept,
    source: input.kind === 'income' ? input.source?.trim() || undefined : undefined,
    accountId: account.id, author: state.activeMember, createdAt: at,
    cardLabel: input.cardLabel, usdAmountCents: input.usdAmountCents,
    arsPerUsdCents: input.arsPerUsdCents, taxPercent: input.taxPercent,
    ivaPercent: input.ivaPercent,
    creditCardPurchase: input.creditCardPurchase, cardCommitmentId: input.cardCommitmentId, cardCycle: input.cardCycle,
  };
  const next: HouseholdState = {
    ...state,
    accounts: state.accounts.map((candidate) =>
      candidate.id === account.id
        ? { ...candidate, balanceCents: candidate.balanceCents + (input.creditCardPurchase ? 0 : signedAmount) }
        : candidate,
    ),
    entries: [entry, ...state.entries],
    auditEvents: [...(state.auditEvents ?? []), { id: crypto.randomUUID(), entryId: entry.id, action: 'created' as const, author: state.activeMember, at, snapshot: { concept, kind: input.kind, amountCents: input.amountCents, accountId: account.id } }],
  };
  writeLocalState(next);
  return next;
}

export function correctEntry(
  state: HouseholdState,
  entryId: string,
  input: { amountCents: number; concept: string; reason: string; accountId?: string; transferToAccountId?: string; usdAmountCents?: number; arsPerUsdCents?: number },
): HouseholdState {
  const existing = state.entries.find((entry) => entry.id === entryId);
  const concept = input.concept.trim();
  const reason = input.reason.trim();
  if (!existing || existing.deletedAt) throw new Error('No encontramos ese movimiento.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('Ingresá un importe mayor que cero.');
  }
  if (!concept) throw new Error('Escribí el concepto del movimiento.');
  if (!reason) throw new Error('Contá brevemente qué corregiste.');

  const delta = input.amountCents - existing.amountCents;
  const signedDelta = existing.kind === 'income' ? delta : -delta;
  const nextAccountId = input.accountId ?? existing.accountId;
  if (!state.accounts.some((candidate) => candidate.id === nextAccountId)) {
    throw new Error('Elegí dónde entró o salió la plata.');
  }
  const accountChanged = nextAccountId !== existing.accountId;
  const nextTransferToId = input.transferToAccountId ?? existing.transferToAccountId;
  if (existing.kind === 'transfer' && (!nextTransferToId || nextTransferToId === nextAccountId || !state.accounts.some((item) => item.id === nextTransferToId))) throw new Error('Elegí dos cuentas diferentes para la transferencia.');
  const signedOriginalAmount = existing.kind === 'income' ? existing.amountCents : -existing.amountCents;
  const signedCorrectedAmount = existing.kind === 'income' ? input.amountCents : -input.amountCents;

  const at = new Date().toISOString();
  const revision: EntryRevision = { amountCents: existing.amountCents, concept: existing.concept, reason, author: state.activeMember, changedAt: at };
  const next: HouseholdState = {
    ...state,
    accounts: state.accounts.map((candidate) => {
      if (existing.kind === 'transfer') {
        let balance = candidate.balanceCents;
        if (candidate.id === existing.accountId) balance += existing.amountCents;
        if (candidate.id === existing.transferToAccountId) balance -= existing.amountCents;
        if (candidate.id === nextAccountId) balance -= input.amountCents;
        if (candidate.id === nextTransferToId) balance += input.amountCents;
        return { ...candidate, balanceCents: balance };
      }
      if (existing.creditCardPurchase) return candidate;
      if (candidate.id === existing.accountId && accountChanged) {
        return { ...candidate, balanceCents: candidate.balanceCents - signedOriginalAmount };
      }
      if (candidate.id === nextAccountId) {
        return {
          ...candidate,
          balanceCents: candidate.balanceCents + (accountChanged ? signedCorrectedAmount : signedDelta),
        };
      }
      return candidate;
    }),
    entries: state.entries.map((entry) =>
      entry.id === entryId
        ? {
            ...entry,
            amountCents: input.amountCents,
            concept,
            accountId: nextAccountId,
            revision,
            revisions: [...(entry.revisions ?? []), revision],
            transferToAccountId: existing.kind === 'transfer' ? nextTransferToId : entry.transferToAccountId,
            usdAmountCents: existing.creditCardPurchase && input.usdAmountCents ? input.usdAmountCents : entry.usdAmountCents,
            arsPerUsdCents: existing.creditCardPurchase && input.arsPerUsdCents ? input.arsPerUsdCents : entry.arsPerUsdCents,
          }
        : entry,
    ),
    commitmentPayments: (state.commitmentPayments ?? []).map((payment) => payment.entryId === entryId ? { ...payment, amountCents: input.amountCents } : payment),
    auditEvents: [...(state.auditEvents ?? []), { id: crypto.randomUUID(), entryId, action: 'edited' as const, author: state.activeMember, at, reason, snapshot: { concept, kind: existing.kind, amountCents: input.amountCents, accountId: nextAccountId } }],
  };
  writeLocalState(next);
  return next;
}

export function recordTransfer(state: HouseholdState, input: { amountCents: number; concept: string; fromAccountId: string; toAccountId: string }): HouseholdState {
  const concept = input.concept.trim();
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new Error('Ingresá un importe mayor que cero.');
  if (!concept) throw new Error('Escribí el motivo de la transferencia.');
  if (input.fromAccountId === input.toAccountId) throw new Error('Elegí dos cuentas diferentes.');
  const from = state.accounts.find((a) => a.id === input.fromAccountId);
  const to = state.accounts.find((a) => a.id === input.toAccountId);
  if (!from || !to) throw new Error('Elegí las cuentas de origen y destino.');
  if (from.balanceCents < input.amountCents) throw new Error('La cuenta de origen no tiene saldo suficiente.');
  const at = new Date().toISOString();
  const entry: LedgerEntry = { id: crypto.randomUUID(), kind: 'transfer', amountCents: input.amountCents, concept, accountId: from.id, transferToAccountId: to.id, author: state.activeMember, createdAt: at };
  const next: HouseholdState = {
    ...state,
    accounts: state.accounts.map((a) => a.id === from.id ? { ...a, balanceCents: a.balanceCents - input.amountCents } : a.id === to.id ? { ...a, balanceCents: a.balanceCents + input.amountCents } : a),
    entries: [entry, ...state.entries],
    auditEvents: [...(state.auditEvents ?? []), { id: crypto.randomUUID(), entryId: entry.id, action: 'transferred' as const, author: state.activeMember, at, snapshot: { concept, kind: 'transfer' as const, amountCents: input.amountCents, accountId: from.id } }],
  };
  writeLocalState(next);
  return next;
}

export function deleteEntry(state: HouseholdState, entryId: string, reason: string): HouseholdState {
  const entry = state.entries.find((item) => item.id === entryId);
  reason = reason.trim();
  if (!entry || entry.deletedAt) throw new Error('Ese movimiento ya no está disponible.');
  if (!reason) throw new Error('Especificá por qué eliminás el movimiento.');
  const at = new Date().toISOString();
  const next: HouseholdState = {
    ...state,
    accounts: state.accounts.map((a) => {
      if (a.id === entry.accountId) return { ...a, balanceCents: a.balanceCents - (entry.creditCardPurchase ? 0 : (entry.kind === 'income' ? 1 : -1) * entry.amountCents) };
      if (entry.kind === 'transfer' && a.id === entry.transferToAccountId) return { ...a, balanceCents: a.balanceCents - entry.amountCents };
      return a;
    }),
    entries: state.entries.map((item) => item.id === entryId ? { ...item, deletedAt: at, deletedBy: state.activeMember, deletionReason: reason } : item),
    commitmentPayments: (state.commitmentPayments ?? []).map((payment) => payment.entryId === entryId ? { ...payment, paid: false, paidAt: undefined, paidBy: undefined } : payment),
    auditEvents: [...(state.auditEvents ?? []), { id: crypto.randomUUID(), entryId, action: 'deleted' as const, author: state.activeMember, at, reason, snapshot: { concept: entry.concept, kind: entry.kind, amountCents: entry.amountCents, accountId: entry.accountId } }],
  };
  writeLocalState(next);
  return next;
}

export function formatMoney(cents: number) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export function formatCompactMoney(cents: number) {
  const roundedToThousands = Math.round(cents / 100_000) / 10;
  return new Intl.NumberFormat('es-AR', {
    maximumFractionDigits: roundedToThousands % 1 === 0 ? 0 : 1,
  }).format(roundedToThousands) + 'k';
}

export function formatTimestamp(isoTimestamp: string) {
  const timestamp = new Date(isoTimestamp);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const dateLabel = timestamp.toDateString() === today.toDateString()
    ? 'Hoy'
    : timestamp.toDateString() === yesterday.toDateString()
      ? 'Ayer'
      : new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' }).format(timestamp);
  const timeLabel = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(timestamp);
  return `${dateLabel} ${timeLabel}`;
}

export function assertLedgerTotals(state: HouseholdState) {
  return state.accounts.every((account) => {
    const openingBalance = state.openingBalances?.filter((entry) => entry.accountId === account.id)
      .reduce((total, entry) => total + (entry.settledCents ?? entry.amountCents), 0) ?? 0;
    const reconciliations = state.openingReconciliations?.filter((entry) => entry.accountId === account.id)
      .reduce((total, entry) => total + entry.amountCents, 0) ?? 0;
    const ledgerBalance = openingBalance + reconciliations + state.entries.filter((entry) => !entry.deletedAt).reduce((total, entry) => {
      if (entry.creditCardPurchase) return total;
      if (entry.kind === 'transfer') return total + (entry.accountId === account.id ? -entry.amountCents : 0) + (entry.transferToAccountId === account.id ? entry.amountCents : 0);
      return total + (entry.accountId === account.id ? (entry.kind === 'income' ? entry.amountCents : -entry.amountCents) : 0);
    }, 0);
    return Math.abs(ledgerBalance - account.balanceCents) <= BALANCE_TOLERANCE_CENTS;
  });
}

