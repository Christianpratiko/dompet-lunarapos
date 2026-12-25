import type { HistorySort } from '../types';

export const historyFilter = $state<{
  fromMonth: string;
  toMonth: string;
  accountId: string;
  categoryId: string;
  minAmount: string;
  maxAmount: string;
  sort: HistorySort;
  open: boolean;
}>({
  fromMonth: '',
  toMonth: '',
  accountId: '',
  categoryId: '',
  minAmount: '',
  maxAmount: '',
  sort: 'date_desc',
  open: false
});

export function resetHistoryFilter(): void {
  historyFilter.fromMonth = '';
  historyFilter.toMonth = '';
  historyFilter.accountId = '';
  historyFilter.categoryId = '';
  historyFilter.minAmount = '';
  historyFilter.maxAmount = '';
  historyFilter.sort = 'date_desc';
}
