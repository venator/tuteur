// OpenAI's Responses API, through the relay (relay.ts): the official SDK pointed at /api/assistant/<id>, which
// adds the key. No stored responses (store: false, which the relay requires): the conversation is sent whole each time,
// so the provider keeps no copy of it; with OpenAI itself (complet), the model's reasoning goes along, encrypted. OpenAI
// caches the unchanged start.
import OpenAI from 'openai';
import { toResponseInputItems } from 'openai/lib/responses/ResponseInputItems';
import { MAX_RESPONSE, sorted, type Adapter, type AdapterOptions, type Attachment, type Turn } from './common';
import { toRelay } from '../i18n';

export function responsesAdapter(o: AdapterOptions): Adapter {
  const client = new OpenAI({
    // The relay replaces it with the real key; the browser never has one.
    apiKey: 'held-by-the-relay',
    baseURL: o.address,
    dangerouslyAllowBrowser: true,
    fetch: o.fetch,
  });
  const tools: OpenAI.Responses.FunctionTool[] = sorted(o.tools).map((d) => ({
    type: 'function',
    name: d.name,
    description: d.description,
    parameters: d.parameters,
    strict: o.complete,
  }));
  const input = (o.history ?? []) as OpenAI.Responses.ResponseInputItem[];

  const image = (i: Attachment) => ({ type: 'input_image' as const, image_url: `data:${i.type};base64,${i.base64}`, detail: 'auto' as const });

  return {
    history: () => input,

    user(text, images) {
      const content: OpenAI.Responses.ResponseInputContent[] = images.map(image);
      content.push({ type: 'input_text', text: text });
      input.push({ role: 'user', content });
    },

    results(results, note) {
      for (const r of results) {
        const output = r.images?.length ? [{ type: 'input_text' as const, text: r.content }, ...r.images.map(image)] : r.content;
        input.push({ type: 'function_call_output', call_id: r.id, output });
      }
      if (note) input.push({ role: 'user', content: [{ type: 'input_text', text: note }] });
    },

    async turn({ onText, signal }): Promise<Turn> {
      for (let trial = 0; ; trial++) {
        const stream = client.responses.stream(
          {
            model: o.model,
            max_output_tokens: MAX_RESPONSE,
            store: false,
            // Without a stored copy, the reasoning comes back encrypted, to be sent with the next turn.
            ...(o.complete ? { include: ['reasoning.encrypted_content' as const] } : {}),
            instructions: o.instructions,
            tools,
            input,
          },
          { signal, headers: toRelay(o.token()) },
        );
        stream.on('response.output_text.delta', (e) => onText(e.delta));
        let r: OpenAI.Responses.Response;
        try {
          r = await stream.finalResponse();
        } catch (e) {
          if (e instanceof OpenAI.APIError || signal.aborted || trial >= 2) throw e;
          continue;
        }
        // Kept whole, encrypted reasoning included: the model reads it back at the next turn.
        input.push(...toResponseInputItems(r.output));
        const calls = r.output.flatMap((i) => {
          if (i.type !== 'function_call') return [];
          let entry: unknown;
          try {
            entry = JSON.parse(i.arguments);
          } catch {
            entry = { INVALID_JSON: i.arguments };
          }
          return [{ id: i.call_id, name: i.name, entry }];
        });
        const refusal = r.output.some((i) => i.type === 'message' && i.content.some((c) => c.type === 'refusal'));
        if (refusal) return { end: 'refused', calls };
        if (r.status === 'incomplete') return { end: 'truncated', calls };
        return { end: calls.length ? 'tools' : 'done', calls };
      }
    },
  };
}
