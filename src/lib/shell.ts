import type { Category, CategoryGroup, Transaction } from './types';

/** Shell actions/state exposed by the (app) layout to the routed tab pages. */
export type Shell = {
  activeAccountId: string | null;
  loggingOut: boolean;
  openAdd: (prefillCategory?: string) => void;
  openAddForCategory: (categoryId: string) => void;
  openEditTx: (tx: Transaction) => void;
  openFixed: (cat: Category) => void;
  openPlanItem: (type: CategoryGroup) => void;
  openFamily: () => void;
  openDetail: (categoryId: string) => void;
  openAccount: () => void;
  openEditAccount: (accountId: string) => void;
  openSplitAllocation: () => void;
  isReloading: () => boolean;
  isInstallAvailable: () => boolean;
  handleInstall: () => void;
  handleReload: () => void;
  handleLogout: () => void;
};
