import { api } from '../api';
import { uid } from '../money';
import type { AiChatResponse, AiIntent } from '../types';

export type AssistantInput = { text?: string; image?: string; month: string; today: string };

export type AssistantMessage =
  | { id: string; role: 'user'; text: string; image?: string }
  | {
      id: string;
      role: 'assistant';
      text: string;
      intent?: AiIntent;
      error?: boolean;
      retry?: AssistantInput;
    };

export const assistant = $state<{ messages: AssistantMessage[]; busy: boolean }>({ messages: [], busy: false });

export function clearAssistant(): void {
  assistant.messages = [];
  assistant.busy = false;
}

async function requestAssistant(input: AssistantInput, onResult?: (res: AiChatResponse) => void): Promise<void> {
  const text = (input.text ?? '').trim();
  if (!text && !input.image) return;
  assistant.busy = true;
  let result: AiChatResponse | null = null;
  try {
    result = await api.aiChat({
      ...(text ? { text } : {}),
      ...(input.image ? { image: input.image } : {}),
      month: input.month,
      today: input.today
    });
    assistant.messages.push({
      id: uid(),
      role: 'assistant',
      text: result.reply || 'Selesai.',
      intent: result.intent
    });
  } catch (err) {
    assistant.messages.push({
      id: uid(),
      role: 'assistant',
      text: err instanceof Error ? err.message : 'Gagal memproses permintaan AI.',
      error: true,
      retry: {
        ...(text ? { text } : {}),
        ...(input.image ? { image: input.image } : {}),
        month: input.month,
        today: input.today
      }
    });
  } finally {
    assistant.busy = false;
  }
  if (result && onResult) onResult(result);
}

export async function sendAssistant(
  input: AssistantInput,
  onResult?: (res: AiChatResponse) => void
): Promise<void> {
  if (assistant.busy) return;
  const text = (input.text ?? '').trim();
  if (!text && !input.image) return;
  assistant.messages.push({
    id: uid(),
    role: 'user',
    text: text || 'Scan gambar',
    ...(input.image ? { image: input.image } : {})
  });
  await requestAssistant(input, onResult);
}

export async function retryAssistant(
  messageId: string,
  onResult?: (res: AiChatResponse) => void
): Promise<void> {
  if (assistant.busy) return;
  const index = assistant.messages.findIndex((m) => m.id === messageId);
  if (index < 0) return;
  const message = assistant.messages[index];
  if (message.role !== 'assistant' || !message.error || !message.retry) return;
  const { retry } = message;
  // Replace the failed bubble with a fresh request for the same input instead
  // of appending another user message.
  assistant.messages.splice(index, 1);
  await requestAssistant(retry, onResult);
}
