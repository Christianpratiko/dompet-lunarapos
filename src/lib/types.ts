export type CategoryGroup = 'income' | 'fixed' | 'variable' | 'saving';
export type TxKind = 'expense' | 'income' | 'transfer' | 'saving';

export interface Account {
  id: string;
  name: string;
  kind: 'cash' | 'bank' | 'ewallet' | 'savings';
  openingBalance: number;
  /** Opening balance plus every movement booked to this account. */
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
  clientId: string;
  kind: TxKind;
  occurredOn: string;
  amount: number;
  accountId: string;
  categoryId?: string;
  note?: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

type HouseholdRole = 'owner' | 'member';

export interface HouseholdRef {
  id: string;
  name: string;
  role: HouseholdRole;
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

export interface BudgetState {
  month: string;
  household: HouseholdRef | null;
  /** The signed-in user's preferred account for new transactions, if any. */
  defaultAccountId: string | null;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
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

export function isSpend(t: Transaction): boolean {
  return t.kind === 'expense' && !t.deletedAt;
}

/** Account a new entry should start on: the user's default, else the first active one. */
export function defaultAccountOf(accounts: Account[], defaultAccountId: string | null): Account | null {
  return accounts.find((a) => a.id === defaultAccountId) ?? accounts[0] ?? null;
}
