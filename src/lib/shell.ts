import type { Category, CategoryGroup } from './types';

/** Shell actions/state exposed by the (app) layout to the routed tab pages. */
export type Shell = {
  activeAccountId: string | null;
  loggingOut: boolean;
  openAdd: (prefillCategory?: string) => void;
  openAddForCategory: (categoryId: string) => void;
  openFixed: (cat: Category) => void;
  openPlanItem: (type: CategoryGroup) => void;
  openFamily: () => void;
  openDetail: (categoryId: string) => void;
  openAccount: () => void;
  openEditAccount: (accountId: string) => void;
  handleLogout: () => void;
};
