export type CategoryGroup = 'income' | 'fixed' | 'variable' | 'saving';
export type TxKind = 'expense' | 'income' | 'transfer' | 'saving';

export interface Account {
  id: string;
  name: string;
  kind: 'cash' | 'bank' | 'ewallet' | 'savings';
  openingBalance: number;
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

export interface KantongLog {
  id: string;
  clientId?: string;
  kantongId: string;
  occurredOn: string;
  amount: number;
  description: string;
}

export interface Kantong {
  id: string;
  name: string;
  color: string;
  budget: number;
  logs: KantongLog[];
}

export type HouseholdRole = 'owner' | 'member';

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
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  kantongs: Kantong[];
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
