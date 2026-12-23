export interface ToastAction {
  label: string;
  onClick: () => void;
}

export const toast = $state<{
  text: string;
  visible: boolean;
  tone: 'ok' | 'error';
  action?: ToastAction;
}>({
  text: '',
  visible: false,
  tone: 'ok'
});

let timer: number | undefined;

export function hideToast(): void {
  clearTimeout(timer);
  timer = undefined;
  toast.visible = false;
  toast.action = undefined;
}

export function showToast(text: string, tone: 'ok' | 'error' = 'ok', action?: ToastAction): void {
  toast.text = text;
  toast.tone = tone;
  toast.action = action;
  toast.visible = true;
  clearTimeout(timer);
  timer = window.setTimeout(
    () => {
      toast.visible = false;
      toast.action = undefined;
    },
    action ? 5000 : tone === 'error' ? 3600 : 2400
  );
}
