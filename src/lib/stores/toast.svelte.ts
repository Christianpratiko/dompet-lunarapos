export const toast = $state<{ text: string; visible: boolean; tone: 'ok' | 'error' }>({
  text: '',
  visible: false,
  tone: 'ok'
});

let timer: number | undefined;

export function showToast(text: string, tone: 'ok' | 'error' = 'ok'): void {
  toast.text = text;
  toast.tone = tone;
  toast.visible = true;
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    toast.visible = false;
  }, tone === 'error' ? 3600 : 2400);
}
