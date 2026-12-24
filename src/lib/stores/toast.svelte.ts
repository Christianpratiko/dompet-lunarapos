export interface ToastAction {
  label: string;
  onClick: () => void;
}

export const toast = $state<{
  text: string;
  visible: boolean;
  tone: 'ok' | 'error';
  action?: ToastAction;
  duration: number;
  seq: number;
}>({
  text: '',
  visible: false,
  tone: 'ok',
  duration: 2400,
  seq: 0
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
  const ms = action ? 5000 : tone === 'error' ? 3600 : 2400;
  toast.duration = ms;
  toast.seq += 1;
  clearTimeout(timer);
  timer = window.setTimeout(
    () => {
      toast.visible = false;
      toast.action = undefined;
    },
    ms
  );
}
