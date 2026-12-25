<script lang="ts">
  // Inlined so the logo is painted with the splash itself, with no network
  // request to race on a cold iOS PWA launch.
  import logo from '$lib/assets/logo.png?inline';
</script>

<!-- Splash shown while the session check is in flight. -->
<div class="splash" role="status" aria-busy="true" aria-label="Memuat aplikasi">
  <div class="splash-lockup">
    <div class="splash-mark">
      <svg class="splash-ring" viewBox="0 0 96 96" aria-hidden="true">
        <circle class="ring-track" cx="48" cy="48" r="44" />
        <circle class="ring-arc" cx="48" cy="48" r="44" />
      </svg>
      <div class="splash-tile">
        <img src={logo} alt="" width="40" height="40" aria-hidden="true" decoding="sync" />
      </div>
    </div>
    <span class="splash-title">Dompet Lunara</span>
    <span class="splash-hint">Menyiapkan anggaran…</span>
    <span class="sr-only">Memuat…</span>
  </div>
</div>

<style>
  .splash {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-6) var(--space-5);
    background: var(--surface-warm);
    color: var(--muted);
    container-type: inline-size;
  }
  .splash-lockup {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    text-align: center;
  }
  .splash-mark {
    position: relative;
    display: grid;
    place-items: center;
    inline-size: 96px;
    block-size: 96px;
    margin-block-end: var(--space-2);
  }
  /* 1:1 with the viewBox so strokes are exact CSS pixels, no resampling blur. */
  .splash-ring {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    fill: none;
    transform-origin: center;
    animation: ring-rotate 1.6s linear infinite;
  }
  .ring-track {
    stroke: var(--border);
    stroke-width: 4;
  }
  .ring-arc {
    stroke: var(--accent);
    stroke-width: 4;
    stroke-linecap: round;
    animation: ring-sweep 1.6s var(--ease-out) infinite;
  }
  @keyframes ring-rotate {
    to { transform: rotate(360deg); }
  }
  /* Circumference of r=44 is 276.5. */
  @keyframes ring-sweep {
    0% { stroke-dasharray: 1 276; stroke-dashoffset: 0; }
    20% { stroke-dasharray: 78 199; stroke-dashoffset: -21; }
    35% { stroke-dasharray: 143 134; stroke-dashoffset: -34; }
    50% { stroke-dasharray: 171 106; stroke-dashoffset: -41; }
    65% { stroke-dasharray: 143 134; stroke-dashoffset: -155; }
    80% { stroke-dasharray: 78 199; stroke-dashoffset: -220; }
    100% { stroke-dasharray: 1 276; stroke-dashoffset: -277; }
  }
  .splash-tile {
    display: grid;
    place-items: center;
    inline-size: 52px;
    block-size: 52px;
    border: 1px solid var(--border-soft);
    border-radius: var(--radius-lg);
    background: var(--brand-tile-bg);
    box-shadow: var(--elev-card);
  }
  .splash-tile img {
    display: block;
    inline-size: 40px;
    block-size: 40px;
    object-fit: contain;
  }
  .splash-title {
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 1.1rem + 3.2cqi, 1.875rem);
    font-weight: 600;
    line-height: 1.08;
    letter-spacing: -0.02em;
    color: var(--fg);
  }
  .splash-hint {
    margin-block-start: var(--space-2);
    font-size: 0.8125rem;
    color: var(--muted);
  }
  @media (prefers-reduced-motion: reduce) {
    .splash-ring { animation-duration: 2.5s; }
    .ring-arc { animation: none; stroke-dasharray: 171 106; }
  }
</style>
