const X1 = 0.22;
const Y1 = 1;
const X2 = 0.36;
const Y2 = 1;

function sampleCurve(t: number, p1: number, p2: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * t * p1 + 3 * inv * t * t * p2 + t * t * t;
}

function sampleDerivative(t: number, p1: number, p2: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * p1 + 6 * inv * t * (p2 - p1) + 3 * t * t * (1 - p2);
}

/**
 * Exact evaluation of cubic-bezier(0.22, 1, 0.36, 1).
 * Solves x(t) = input for t with Newton-Raphson, falling back to bisection.
 */
export function easeAppleOut(input: number): number {
  if (input <= 0) return 0;
  if (input >= 1) return 1;

  let t = input;
  for (let i = 0; i < 8; i++) {
    const x = sampleCurve(t, X1, X2) - input;
    if (Math.abs(x) < 1e-7) return sampleCurve(t, Y1, Y2);
    const dx = sampleDerivative(t, X1, X2);
    if (Math.abs(dx) < 1e-7) break;
    t -= x / dx;
  }

  let lo = 0;
  let hi = 1;
  t = input;
  for (let i = 0; i < 32; i++) {
    const x = sampleCurve(t, X1, X2);
    if (Math.abs(x - input) < 1e-7) break;
    if (x < input) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }

  return sampleCurve(t, Y1, Y2);
}

export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia !== 'undefined' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Shared duration tokens (ms). Mirrors the CSS --dur-* scale in app.css. */
export const DUR = {
  fast: 150,
  med: 240,
  slow: 300
} as const;

export const EASE_OUT_CSS = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Shared bottom-sheet enter/exit: slide up while settling from a subtle scale. */
export function sheetSlide(
  _node: Element,
  { duration, easing }: { duration: number; easing: (t: number) => number }
) {
  return {
    duration,
    easing,
    css: (t: number) =>
      `opacity: ${t}; transform: translateY(${(1 - t) * 28}px) scale(${0.98 + 0.02 * t});`
  };
}

/** Step between staggered rows when a list is updated in place. */
export const STAGGER_MS = 30;

const mountedIntros = new Set<string>();

/**
 * True only the first time a surface mounts in this app session, so count-up
 * intros replay after a full reload, not on every bottom-tab switch.
 */
export function takeMountIntro(key: string): boolean {
  if (typeof window === 'undefined') return false;
  if (mountedIntros.has(key)) return false;
  mountedIntros.add(key);
  return true;
}
