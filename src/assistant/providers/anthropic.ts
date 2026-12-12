// Anthropic's Messages API, through the relay (relay.ts): the official SDK pointed at /api/assistant/<id>,
// which adds the key. Replies stream. With Anthropic itself (complet), the model thinks as much as each step needs
// (adaptive thinking), and the conversation is cached from the start up to its last message, so each turn pays full
// price only for what is new; an Anthropic-compatible provider gets the plain Messages API.
//
// The model's reasoning (thinking blocks) goes back with the history, and Anthropic seals each block to everything
// before it: the instructions, the tools and the earlier messages. Those are fixed for as long as the tab is open, but a
// conversation taken up after the page is reloaded gets the instructions and tools of that moment: after a new version
// of the site, or a change to AGENTS.md or PRODUCT.md, Anthropic refuses the old blocks. The history then loses its
// reasoning, once; what the model said and did stays.
import Anthropic from '@anthropic-ai/sdk';
import { MAX_RESPONSE, sorted, type Adapter, type AdapterOptions, type Turn } from './common';
import { toRelay } from '../i18n';

/** Whether Anthropic refused the history's thinking blocks, as sealed to instructions, tools or messages since changed. */
function thinkingRefused(e: unknown): boolean {
  if (!(e instanceof Anthropic.BadRequestError)) return false;
  const m = e.apiMessage ?? e.message;
  return /signature/i.test(m) && /thinking/i.test(m);
}

/** Takes the thinking blocks out of the history; whether there were any. */
function forgetThinking(messages: Anthropic.MessageParam[]): boolean {
  let forgotten = false;
  messages.forEach((m, i) => {
    if (m.role !== 'assistant' || typeof m.content === 'string') return;
    const keptOnes = m.content.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking');
    if (keptOnes.length === m.content.length) return;
    forgotten = true;
    // A reply cut off while thinking had nothing else, and a message can't be empty.
    messages[i] = { role: 'assistant', content: keptOnes.length ? keptOnes : [{ type: 'text', text: '…' }] };
  });
  return forgotten;
}

export function anthropicAdapter(o: AdapterOptions): Adapter {
  const client = new Anthropic({
    // The relay replaces it with the real key; the browser never has one.
    apiKey: 'held-by-the-relay',
    baseURL: o.address,
    dangerouslyAllowBrowser: true,
    fetch: o.fetch,
  });
  const tools: Anthropic.Tool[] = sorted(o.tools).map((d) => ({
    name: d.name,
    description: d.description,
    input_schema: d.parameters as Anthropic.Tool.InputSchema,
    // A whole file arrives as it is written rather than in one burst at the end; the input is checked before use
    // (tools.ts), as the server no longer checks it.
    ...(o.complete ? { eager_input_streaming: true } : {}),
  }));
  const messages = (o.history ?? []) as Anthropic.MessageParam[];

  return {
    history: () => messages,

    user(text, images) {
      const content: Anthropic.ContentBlockParam[] = images.map((i) => ({
        type: 'image',
        source: { type: 'base64', media_type: i.type, data: i.base64 },
      }));
      content.push({ type: 'text', text: text });
      // After a question with buttons the reply ended on its tools' results: the owner's answer joins them in the same turn.
      const last = messages.at(-1);
      if (last?.role === 'user' && Array.isArray(last.content)) last.content.push(...content);
      else messages.push({ role: 'user', content });
    },

    results(results, note) {
      const content: Anthropic.ContentBlockParam[] = results.map((r) => ({
        type: 'tool_result',
        tool_use_id: r.id,
        content: r.images?.length
          ? [{ type: 'text', text: r.content }, ...r.images.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.type, data: i.base64 } }))]
          : r.content,
        is_error: r.error,
      }));
      if (note) content.push({ type: 'text', text: note });
      messages.push({ role: 'user', content });
    },

    async turn({ onText, signal }): Promise<Turn> {
      // A reply whose tool input couldn't be read, or a connection dropped midway, is asked for again, twice at most;
      // the provider's own refusals are not, but for the old reasoning's, once it is out of the history.
      for (let trial = 0, forgotten = false; ; trial++) {
        const stream = client.messages.stream(
          {
            model: o.model,
            max_tokens: MAX_RESPONSE,
            system: [{ type: 'text', text: o.instructions }],
            tools,
            messages,
            ...(o.complete ? { thinking: { type: 'adaptive' }, cache_control: { type: 'ephemeral' } } : {}),
          },
          { signal, headers: toRelay(o.token()) },
        );
        stream.on('text', onText);
        let m: Anthropic.Message;
        try {
          m = await stream.finalMessage();
        } catch (e) {
          if (!forgotten && !signal.aborted && thinkingRefused(e) && forgetThinking(messages)) {
            forgotten = true;
            continue;
          }
          if (e instanceof Anthropic.APIError || signal.aborted || trial >= 2) throw e;
          continue;
        }
        // Kept whole, thinking included: the model reads it back at the next turn.
        messages.push({ role: 'assistant', content: m.content });
        const calls = m.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, entry: b.input }] : []));
        if (m.stop_reason === 'refusal') return { end: 'refused', calls };
        if (m.stop_reason === 'max_tokens') return { end: 'truncated', calls };
        return { end: calls.length ? 'tools' : 'done', calls };
      }
    },
  };
}
