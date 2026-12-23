<script lang="ts">
  import { onMount } from 'svelte';
  import AuthShell from '$lib/components/AuthShell.svelte';
  import SplashScreen from '$lib/components/SplashScreen.svelte';

  // Temporary inspection page: real splash markup, frozen or scrubbed.
  const CYCLE = 1600;

  let paused = $state(true);
  let phase = $state(0); // ms into the 1600ms loop
  let zoom = $state(1);

  let root = $state<HTMLDivElement | null>(null);

  // Live phase readout while the animation runs.
  onMount(() => {
    let raf = 0;
    const tick = () => {
      if (!paused && root) {
        const a = root.querySelector<SVGElement>('.ring-arc');
        const anim = a?.getAnimations()[0];
        if (anim && typeof anim.currentTime === 'number') phase = Math.round(anim.currentTime % CYCLE);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  const offset = $derived(-phase);
</script>

<svelte:head><title>Pratinjau splash</title></svelte:head>

<AuthShell>
  <div class="preview">
    <div class="bar">
      <strong>Pratinjau splash</strong>
      <div class="controls">
        <button type="button" onclick={() => (paused = !paused)}>
          {paused ? 'Jalankan' : 'Jeda'}
        </button>
        <label>
          Fase
          <input type="range" min="0" max={CYCLE - 1} step="10" bind:value={phase} oninput={() => (paused = true)} />
          <span class="money">{phase} ms</span>
        </label>
        <fieldset class="zoom">
          <legend>Zoom</legend>
          {#each [1, 2, 4] as z}
            <label>
              <input type="radio" name="zoom" value={z} bind:group={zoom} />
              {z}×
            </label>
          {/each}
        </fieldset>
      </div>
    </div>

    <div class="viewport" style="--zoom: {zoom}">
      <div
        class:paused
        class="frame"
        bind:this={root}
        style="--offset: {offset}ms"
      >
        <SplashScreen />
      </div>
    </div>
  </div>
</AuthShell>

<style>
  .preview {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-block-size: 0;
  }
  .bar {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-block-end: 1px solid var(--border-soft);
    background: var(--bg);
    font-size: 0.75rem;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  button {
    padding: 4px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    background: var(--bg);
    color: var(--fg);
    font-size: 0.75rem;
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  input[type='range'] {
    inline-size: 140px;
  }
  .zoom {
    display: flex;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    border: 0;
  }
  .zoom legend {
    padding: 0;
    margin-inline-end: var(--space-1);
  }
  .viewport {
    flex: 1;
    min-block-size: 0;
    display: grid;
    place-items: center;
    overflow: auto;
    padding: var(--space-6);
  }
  .frame {
    display: flex;
    inline-size: 393px;
    block-size: 560px;
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    transform: scale(var(--zoom));
    transform-origin: center;
  }
  /* Hold the ring at one phase: negative delay seeks, paused stops the clock. */
  .frame :global(.splash-mark .splash-ring),
  .frame :global(.splash-mark .ring-arc) {
    animation-delay: var(--offset);
  }
  .frame.paused :global(.splash-mark .splash-ring),
  .frame.paused :global(.splash-mark .ring-arc) {
    animation-play-state: paused;
  }
</style>
