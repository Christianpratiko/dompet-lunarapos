import { formatNumber, onlyDigits } from './money';

export type AmountInputOptions = {
  /** Canonical value: raw digits only. */
  value: string;
  /** Called on each keystroke with non-digits stripped. */
  oninput?: (digits: string) => void;
  /** Called on blur with the final digits. */
  onblur?: (digits: string, node: HTMLInputElement) => void;
  /** Show "0" instead of an empty field when blurred with no digits. */
  zeroOnEmpty?: boolean;
};

function displayValue(raw: string, zeroOnEmpty: boolean): string {
  if (!raw) return zeroOnEmpty ? '0' : '';
  return formatNumber(Number(raw));
}

/** Amount input action: digits only while editing, thousand-separated when blurred. */
export function amountInput(node: HTMLInputElement, initial: AmountInputOptions) {
  let options = initial;
  let focused = document.activeElement === node;

  const render = () => {
    const next = focused
      ? onlyDigits(options.value)
      : displayValue(onlyDigits(options.value), !!options.zeroOnEmpty);
    if (node.value !== next) node.value = next;
  };

  const onfocus = () => {
    focused = true;
    const raw = onlyDigits(node.value);
    if (node.value !== raw) node.value = raw;
  };

  const oninput = () => {
    const raw = onlyDigits(node.value);
    if (node.value !== raw) {
      const pos = node.selectionStart ?? node.value.length;
      const digitsBefore = onlyDigits(node.value.slice(0, pos)).length;
      node.value = raw;
      node.setSelectionRange(digitsBefore, digitsBefore);
    }
    options.oninput?.(raw);
  };

  const onblur = () => {
    focused = false;
    const raw = onlyDigits(node.value);
    const next = displayValue(raw, !!options.zeroOnEmpty);
    if (node.value !== next) node.value = next;
    options.onblur?.(raw, node);
  };

  node.addEventListener('focus', onfocus);
  node.addEventListener('input', oninput);
  node.addEventListener('blur', onblur);
  render();

  return {
    update(next: AmountInputOptions) {
      options = next;
      if (!focused) render();
    },
    destroy() {
      node.removeEventListener('focus', onfocus);
      node.removeEventListener('input', oninput);
      node.removeEventListener('blur', onblur);
    }
  };
}
