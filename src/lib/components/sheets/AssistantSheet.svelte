<script lang="ts">
  import { onDestroy } from 'svelte';
  import BottomSheet from '$lib/components/BottomSheet.svelte';
  import { assistant, clearAssistant, retryAssistant, sendAssistant, type AssistantMessage } from '$lib/stores/assistant.svelte';
  import { budget } from '$lib/stores/budget.svelte';
  import { showToast } from '$lib/stores/toast.svelte';
  import { todayISO } from '$lib/money';
  import { fileToImageDataUrl } from '$lib/image';
  import { fly } from 'svelte/transition';
  import { DUR, easeAppleOut } from '$lib/motion';
  import { motionPrefs } from '$lib/motionState.svelte';
  import type { AiChatResponse, PlanSuggestion, ReceiptSuggestion } from '$lib/types';
  const reducedMotion = $derived(motionPrefs.reduced);

  let {
    onClose,
    onTransaction,
    onPlan
  }: {
    onClose: () => void;
    onTransaction: (s: ReceiptSuggestion) => void;
    onPlan: (p: PlanSuggestion) => void;
  } = $props();

  let draft = $state('');
  let reading = $state(false);
  let bodyEl: HTMLDivElement | undefined = $state();
  let inputEl: HTMLTextAreaElement | undefined = $state();
  let fileInput: HTMLInputElement | undefined = $state();

  const busy = $derived(assistant.busy || reading);
  let destroyed = false;
  onDestroy(() => {
    destroyed = true;
  });

  $effect(() => {
    void assistant.messages.length;
    void assistant.busy;
    if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
  });

  function handleResult(res: AiChatResponse) {
    if (destroyed) return;
    if (res.intent === 'transaction' && res.transaction) {
      onTransaction(res.transaction);
    } else if (res.intent === 'plan' && res.plan) {
      onPlan(res.plan);
    }
  }

  function handleRetry(messageId: string) {
    if (busy) return;
    void retryAssistant(messageId, handleResult);
  }

  function resetChat() {
    if (assistant.busy) return;
    clearAssistant();
    draft = '';
  }

  async function copyMessage(msg: AssistantMessage) {
    const text = msg.text.trim() || (msg.role === 'user' && msg.image ? '[Gambar]' : '');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Pesan disalin');
    } catch {
      showToast('Gagal menyalin pesan', 'error');
    }
  }

  function quickSummary() {
    if (busy) return;
    void sendAssistant(
      {
        text: 'Buat ringkasan anggaran bulan ini.',
        month: budget.state.month,
        today: todayISO()
      },
      handleResult
    );
  }

  function quickPacing() {
    if (busy) return;
    void sendAssistant(
      {
        text: 'Berapa sisa aman belanja per hari?',
        month: budget.state.month,
        today: todayISO()
      },
      handleResult
    );
  }

  function pickImage() {
    if (busy) return;
    fileInput?.click();
  }

  function fillPlanPrompt() {
    draft = 'Susun rencana bulan ini berdasarkan pos dan riwayat pengeluaran saya.';
    inputEl?.focus();
  }

  async function submitText(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    draft = '';
    await sendAssistant(
      { text, month: budget.state.month, today: todayISO() },
      handleResult
    );
  }

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    void submitText(draft);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    void submitText(draft);
  }

  async function handleFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || busy) return;
    reading = true;
    try {
      const dataUrl = await fileToImageDataUrl(file);
      const text = draft.trim();
      draft = '';
      await sendAssistant(
        { text, image: dataUrl, month: budget.state.month, today: todayISO() },
        handleResult
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membaca gambar.', 'error');
    } finally {
      reading = false;
    }
  }
</script>

<BottomSheet label="Asisten AI" tall onclose={onClose}>
  <div class="sheet-head">
    <span class="handle" aria-hidden="true"></span>
    <div class="sheet-head-row">
      <button type="button" class="head-action" onclick={onClose}>Tutup</button>
      <span class="sheet-title">Asisten <span class="ai-badge">AI</span></span>
      <button
        type="button"
        class="head-action"
        onclick={resetChat}
        disabled={busy || assistant.messages.length === 0}
      >Baru</button>
    </div>
  </div>
  <div class="sheet-body assistant-body" bind:this={bodyEl} aria-busy={assistant.busy}>
    {#if assistant.messages.length === 0}
      <div class="assistant-empty">
        <p class="assistant-intro">
          Ceritakan pengeluaran, susun rencana bulanan, atau minta ringkasan. Bisa juga kirim foto struk.
        </p>
        <div class="assistant-chips">
          <button type="button" class="assistant-chip" onclick={quickPacing} disabled={busy}>
            Sisa aman per hari
          </button>
          <button type="button" class="assistant-chip" onclick={quickSummary} disabled={busy}>
            Ringkasan bulan ini
          </button>
          <button type="button" class="assistant-chip" onclick={pickImage} disabled={busy}>
            Scan struk
          </button>
          <button type="button" class="assistant-chip" onclick={fillPlanPrompt} disabled={busy}>
            Susun rencana
          </button>
        </div>
      </div>
    {:else}
      {#each assistant.messages as msg (msg.id)}
        {#if msg.role === 'user'}
          <div class="chat-row user" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}>
            <div class="chat-bubble-wrap user">
              <div class="chat-bubble user">
                {#if msg.image}
                  <img class="chat-image" src={msg.image} alt="Lampiran gambar" />
                {/if}
                {#if msg.text}
                  <span>{msg.text}</span>
                {/if}
              </div>
              <button
                type="button"
                class="chat-copy"
                aria-label="Salin pesan"
                title="Salin pesan"
                onclick={() => copyMessage(msg)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="9" y="9" width="11" height="11" rx="2" />
                  <path d="M5 15V6a2 2 0 012-2h9" />
                </svg>
              </button>
            </div>
          </div>
        {:else}
          <div class="chat-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}>
            <div class="chat-bubble-wrap">
              <div
                class="chat-bubble assistant"
                class:error={msg.error}
                role={msg.error ? 'alert' : undefined}
              >{msg.text}</div>
              <div class="chat-actions">
                <button
                  type="button"
                  class="chat-copy"
                  aria-label="Salin pesan"
                  title="Salin pesan"
                  onclick={() => copyMessage(msg)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="9" y="9" width="11" height="11" rx="2" />
                    <path d="M5 15V6a2 2 0 012-2h9" />
                  </svg>
                </button>
                {#if msg.error && msg.retry}
                  <button
                    type="button"
                    class="chat-retry"
                    onclick={() => handleRetry(msg.id)}
                    disabled={busy}
                  >Coba lagi</button>
                {/if}
              </div>
            </div>
          </div>
        {/if}
      {/each}
      {#if assistant.busy}
        <div class="chat-row" in:fly={{ y: 4, opacity: 0, duration: reducedMotion ? 0 : DUR.med, easing: easeAppleOut }}>
          <div class="chat-bubble assistant chat-typing">
            <span class="spinner" aria-hidden="true"></span>
            Menganalisa…
          </div>
        </div>
      {/if}
    {/if}
  </div>
  <form class="assistant-composer" onsubmit={handleSubmit}>
    <input
      bind:this={fileInput}
      class="sr-only"
      type="file"
      accept="image/*"
      aria-label="Pilih gambar"
      tabindex="-1"
      onchange={handleFile}
    />
    <button
      type="button"
      class="assistant-attach"
      aria-label="Lampirkan gambar"
      title="Lampirkan gambar"
      onclick={pickImage}
      disabled={busy}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 7h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1z" />
        <circle cx="12" cy="13" r="3.5" />
      </svg>
    </button>
    <label class="sr-only" for="assistant-input">Tulis pesan untuk Asisten AI</label>
    <textarea
      id="assistant-input"
      class="assistant-input"
      rows="1"
      placeholder="Tulis pesan…"
      bind:this={inputEl}
      bind:value={draft}
      onkeydown={handleKeydown}
      disabled={busy}
    ></textarea>
    <button
      type="submit"
      class="assistant-send"
      aria-label="Kirim"
      title="Kirim"
      disabled={busy || !draft.trim()}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m0 0l-6 6m6-6l6 6" /></svg>
    </button>
  </form>
</BottomSheet>
