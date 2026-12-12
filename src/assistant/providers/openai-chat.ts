// The Chat Completions API, which nearly every « OpenAI-compatible » provider offers, through the relay
// (relay.ts): OpenAI's official SDK pointed at /api/assistant/<id>, which adds the key. The conversation is
// sent whole each time and nothing asks the provider to keep it (the relay refuses store: true). In this format the
// model's reasoning, if it has any, doesn't carry from one turn to the next: only its text and tool calls do.
import OpenAI from 'openai';
import { MAX_RESPONSE, sorted, type Adapter, type AdapterOptions, type Turn } from './common';
import { toRelay } from '../i18n';

/** A tool call's arguments, or what they were if they aren't JSON (tools.ts says so to the model). */
function read(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { INVALID_JSON: text };
  }
}

export function chatAdapter(o: AdapterOptions): Adapter {
  const client = new OpenAI({
    // The relay replaces it with the real key; the browser never has one.
    apiKey: 'held-by-the-relay',
    baseURL: o.address,
    dangerouslyAllowBrowser: true,
    fetch: o.fetch,
  });
  const tools: OpenAI.Chat.ChatCompletionFunctionTool[] = sorted(o.tools).map((d) => ({
    type: 'function',
    function: { name: d.name, description: d.description, parameters: d.parameters, ...(o.complete ? { strict: true } : {}) },
  }));
  // The instructions are read afresh for a conversation taken up again: the first message is always today's.
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: o.instructions },
    ...((o.history ?? []) as OpenAI.Chat.ChatCompletionMessageParam[]).slice(1),
  ];

  return {
    history: () => messages,

    user(text, images) {
      // Plain text when there is no photo: the form every compatible provider takes.
      if (!images.length) {
        messages.push({ role: 'user', content: text });
        return;
      }
      const content: OpenAI.Chat.ChatCompletionContentPart[] = images.map((i) => ({
        type: 'image_url',
        image_url: { url: `data:${i.type};base64,${i.base64}` },
      }));
      content.push({ type: 'text', text: text });
      messages.push({ role: 'user', content });
    },

    results(results, note) {
      for (const r of results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.content });
      // A tool's message holds text only: its images follow in a message of their own, after all the results.
      const images = results.flatMap((r) => r.images ?? []);
      if (images.length) {
        const content: OpenAI.Chat.ChatCompletionContentPart[] = [
          { type: 'text', text: 'Images shown by the tools above:' },
          ...images.map((i) => ({ type: 'image_url' as const, image_url: { url: `data:${i.type};base64,${i.base64}` } })),
        ];
        if (note) content.push({ type: 'text', text: note });
        messages.push({ role: 'user', content });
      } else if (note) messages.push({ role: 'user', content: note });
    },

    async turn({ onText, signal }): Promise<Turn> {
      // As the other formats: a reply cut midway is asked for again, twice at most; the provider's refusals are not.
      for (let trial = 0; ; trial++) {
        const stream = client.chat.completions.stream(
          {
            model: o.model,
            messages,
            tools,
            // OpenAI's own name for the limit, and the older one compatible providers know.
            ...(o.complete ? { max_completion_tokens: MAX_RESPONSE } : { max_tokens: MAX_RESPONSE }),
          },
          { signal, headers: toRelay(o.token()) },
        );
        stream.on('content', (delta) => onText(delta));
        let r: OpenAI.Chat.ChatCompletion;
        try {
          r = await stream.finalChatCompletion();
        } catch (e) {
          if (e instanceof OpenAI.APIError || signal.aborted || trial >= 2) throw e;
          continue;
        }
        const choice = r.choices[0];
        const m = choice?.message;
        const functions = (m?.tool_calls ?? []).filter(
          (t): t is OpenAI.Chat.ChatCompletionMessageFunctionToolCall => t.type === 'function',
        );
        const calls = functions.map((t) => ({ id: t.id, name: t.function.name, entry: read(t.function.arguments) }));
        // The reply as the API takes it back: its text and its tool calls, without what the SDK adds to them.
        const tool_calls = functions.map((t) => ({
          id: t.id,
          type: 'function' as const,
          function: { name: t.function.name, arguments: t.function.arguments },
        }));
        messages.push({ role: 'assistant', content: m?.content ?? '', ...(tool_calls.length ? { tool_calls } : {}) });
        if (m?.refusal || choice?.finish_reason === 'content_filter') return { end: 'refused', calls };
        if (choice?.finish_reason === 'length') return { end: 'truncated', calls };
        return { end: calls.length ? 'tools' : 'done', calls };
      }
    },
  };
}
