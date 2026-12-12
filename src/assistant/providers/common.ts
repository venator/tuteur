// What the conversation (conversation.svelte.ts) needs from a provider, whichever it is. Each adapter keeps the history
// in its provider's own format and sends it back whole and unchanged at every turn, the model's reasoning included:
// both providers read it back, and an unchanged beginning is what they cache.
import { words } from '../i18n';

export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema of the input. */
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  entry: unknown;
}

export interface Attachment {
  type: 'image/jpeg';
  base64: string;
}

export interface ToolResult {
  id: string;
  content: string;
  error: boolean;
  /** Images the tool shows the model (view_image), with the result where the format allows, just after it otherwise. */
  images?: Attachment[];
}

/** How a reply ended: done, waiting for its tools' results, cut off at its length limit, or refused. */
export type End = 'done' | 'tools' | 'truncated' | 'refused';

export interface Turn {
  end: End;
  /** The tools the model called; on 'truncated' or 'refused' they are answered with an error, never run. */
  calls: ToolCall[];
}

export interface Adapter {
  /** The conversation so far in the provider's format, as plain data the device can keep (memory.ts). */
  history(): unknown[];
  user(text: string, images: Attachment[]): void;
  /** The results of the last reply's tools, and possibly a note for the model alongside them. */
  results(results: ToolResult[], note?: string): void;
  turn(o: { onText: (delta: string) => void; signal: AbortSignal }): Promise<Turn>;
}

export interface AdapterOptions {
  model: string;
  instructions: string;
  tools: ToolDefinition[];
  /** The provider's address on the relay (worker/assistant.ts), which holds its key: <site>/api/assistant/<id>. */
  address: string;
  /** Whether the provider takes the format's newer features (Connection.complet, src/assistant/models.ts). */
  complete: boolean;
  /** The owner's GitHub token, for the relay; read at each request. */
  token: () => string;
  /** A conversation kept on the device, to go on with (Adapter.historique). */
  history?: unknown[];
  /** For the tests: the SDK's network access. */
  fetch?: typeof fetch;
}

/** The longest reply asked for, thinking included (the relay accepts up to MAX_OUTPUT). */
export const MAX_RESPONSE = 16000;

/** Tools in a fixed order: they come first in what the provider caches. */
export const sorted = (tools: ToolDefinition[]) => [...tools].sort((a, b) => a.name.localeCompare(b.name));

/** What the owner reads when a request fails. Both SDKs give the status and the parsed body of an error. */
export function errorMessage(e: unknown, provider: string): string {
  const x = e as { status?: number; error?: any; name?: string; message?: string };
  if (x?.name === 'AbortError' || /aborted|abort/i.test(x?.name ?? '') || /Request was aborted/i.test(x?.message ?? '')) return words.conversation.stopped;
  // The relay's own refusals carry a message for the owner.
  if (typeof x?.error?.error === 'string') return x.error.error;
  const detail: string = x?.error?.error?.message ?? x?.error?.message ?? x?.message ?? '';
  switch (x?.status) {
    case 401:
    case 403:
      return words.provider.keyRefused(provider);
    case 429:
      return words.provider.limited(provider);
    case 500:
    case 502:
    case 503:
    case 529:
      return words.provider.down(provider);
    case undefined:
      return words.provider.interrupted(detail);
    default:
      return words.provider.refused(provider, x.status, detail);
  }
}
