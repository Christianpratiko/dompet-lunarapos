export type CategoryGroup = 'income' | 'fixed' | 'variable';

export type AccountColor = 'blue' | 'green' | 'amber' | 'rose' | 'violet' | 'teal';

export interface Account {
  id: string;
  name: string;
  kind: 'cash' | 'bank' | 'ewallet' | 'savings';
  color: AccountColor | null;
  /** Month balance: every movement booked to this account in the loaded month. */
  balance: number;
  /** Monthly envelope: how much of this account is planned for the loaded month. */
  allocation: number;
}

export interface Category {
  id: string;
  name: string;
  group: CategoryGroup;
  planned: number;
  sortOrder: number;
}

export interface Transaction {
  id: string;
  occurredOn: string;
  amount: number;
  accountId: string;
  categoryId?: string;
  note?: string;
  /** Optimistic row queued in the offline outbox until the server confirms it. */
  pending?: boolean;
  createdBy?: string;
  createdAt?: string;
  editedBy?: string;
  editedAt?: string;
  deletedBy?: string;
  deletedAt?: string;
  createdByName?: string;
  editedByName?: string;
  deletedByName?: string;
}

export interface TxPatch {
  amount?: number;
  accountId?: string;
  categoryId?: string | null;
  note?: string | null;
  occurredOn?: string;
}

export interface HistoryTransaction extends Transaction {
  accountName: string;
  categoryName?: string;
}

export type HistorySort = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

export interface HistoryQuery {
  from?: string;
  to?: string;
  accountId?: string;
  categoryId?: string;
  q?: string;
  minAmount?: number;
  maxAmount?: number;
  sort?: HistorySort;
  limit?: number;
  offset?: number;
}

export interface HistoryCategoryTotal {
  categoryId: string | null;
  name: string;
  amount: number;
  count: number;
}

export interface HistoryResponse {
  transactions: HistoryTransaction[];
  total: number;
  totalAmount: number;
  byCategory: HistoryCategoryTotal[];
}

export type HouseholdRole = 'owner' | 'editor' | 'viewer';

export interface MonthReportCategory {
  categoryId: string;
  name: string;
  group: 'fixed' | 'variable';
  planned: number;
  actual: number;
}

export interface MonthReport {
  month: string;
  income: number;
  fixedPlanned: number;
  fixedActual: number;
  variablePlanned: number;
  variableActual: number;
  totalPlanned: number;
  totalActual: number;
  byCategory: MonthReportCategory[];
}

export interface ReportsResponse {
  end: string;
  months: MonthReport[];
}

export type ImportRowStatus = 'ok' | 'error' | 'duplicate';

export interface ImportRow {
  line: number;
  date: string;
  amount: number;
  account: string;
  accountId: string | null;
  category: string;
  categoryId: string | null;
  note: string;
  status: ImportRowStatus;
  error?: string;
}

export interface ImportPreview {
  rows: ImportRow[];
  summary: { total: number; ok: number; errors: number; duplicates: number };
}

export interface ImportResult {
  imported: number;
  skipped: number;
}

export interface HouseholdRef {
  id: string;
  name: string;
  role: HouseholdRole;
  cycleStartDay: number;
  memberCount?: number;
  members?: HouseholdMember[];
}

export interface HouseholdMember {
  id: string;
  name: string | null;
  email: string;
  picture: string | null;
  role: HouseholdRole;
}

export interface HouseholdWithMembers extends HouseholdRef {
  members: HouseholdMember[];
}

export interface InviteInfo {
  valid: boolean;
  reason?: 'not_found' | 'used' | 'expired';
  householdName?: string;
  expiresAt?: string;
}

export interface RecentTransaction {
  categoryId: string;
  accountId: string;
  amount: number;
  note: string;
}

export interface TrendCategory {
  name: string;
  amount: number;
}

export interface TrendMonth {
  month: string;
  total: number;
  fixed: number;
  variable: number;
  byCategory: TrendCategory[];
}

export interface BudgetState {
  month: string;
  household: HouseholdRef | null;
  /** The signed-in user's preferred account for new transactions, if any. */
  defaultAccountId: string | null;
  /** True once any account allocation this month was set manually. */
  allocationManual: boolean;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  recent: RecentTransaction[];
  trend: TrendMonth[];
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  picture: string | null;
}

export interface ReceiptSuggestion {
  amount: number;
  category: string;
  note: string;
  date: string;
}

export interface PlanSuggestionItem {
  name: string;
  amount: number;
}

export interface PlanSuggestion {
  note: string;
  income: PlanSuggestionItem[];
  fixed: PlanSuggestionItem[];
  variable: PlanSuggestionItem[];
}

export type AiIntent = 'transaction' | 'plan' | 'summary' | 'pacing' | 'chat';

export interface AiChatResponse {
  intent: AiIntent;
  reply: string;
  transaction?: ReceiptSuggestion;
  plan?: PlanSuggestion;
}

/** Account a new entry should start on: the user's default, else the first active one. */
export function defaultAccountOf(accounts: Account[], defaultAccountId: string | null): Account | null {
  return accounts.find((a) => a.id === defaultAccountId) ?? accounts[0] ?? null;
}
