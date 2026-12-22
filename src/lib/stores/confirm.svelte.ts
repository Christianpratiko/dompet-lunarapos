type Action = () => Promise<void> | void;

export const confirmDialog = $state<{
  open: boolean;
  title: string;
  message: string;
  action: Action | null;
  busy: boolean;
  error: string | null;
  confirmLabel: string;
  busyLabel: string;
}>({
  open: false,
  title: '',
  message: '',
  action: null,
  busy: false,
  error: null,
  confirmLabel: 'Hapus',
  busyLabel: 'Menghapus…'
});

export function askConfirm(
  title: string,
  message: string,
  action: Action,
  labels?: { confirm?: string; busy?: string }
): void {
  confirmDialog.title = title;
  confirmDialog.message = message;
  confirmDialog.action = action;
  confirmDialog.error = null;
  confirmDialog.busy = false;
  confirmDialog.confirmLabel = labels?.confirm ?? 'Hapus';
  confirmDialog.busyLabel = labels?.busy ?? 'Menghapus…';
  confirmDialog.open = true;
}

export function closeConfirm(): void {
  if (confirmDialog.busy) return;
  confirmDialog.open = false;
  confirmDialog.action = null;
  confirmDialog.error = null;
}

export async function runConfirm(): Promise<void> {
  const action = confirmDialog.action;
  if (!action || confirmDialog.busy) return;
  confirmDialog.busy = true;
  confirmDialog.error = null;
  try {
    await action();
    confirmDialog.open = false;
    confirmDialog.action = null;
  } catch (e) {
    confirmDialog.error = e instanceof Error ? e.message : 'Aksi gagal. Coba lagi.';
  } finally {
    confirmDialog.busy = false;
  }
}
