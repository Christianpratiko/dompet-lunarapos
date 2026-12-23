export type CategoryGroup = 'income' | 'fixed' | 'variable';

export interface Account {
  id: string;
  name: string;
  kind: 'cash' | 'bank' | 'ewallet' | 'savings';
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

/** Account a new entry should start on: the user's default, else the first active one. */
export function defaultAccountOf(accounts: Account[], defaultAccountId: string | null): Account | null {
  return accounts.find((a) => a.id === defaultAccountId) ?? accounts[0] ?? null;
}
