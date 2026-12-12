// Replies as each format streams them (Server-Sent Events), for the tests of the Assistant: the browser test
// (assistant.spec.ts) and the adapters' (providers.spec.ts). A reply is a list of blocks: text, or a tool call.

export type Block = { text: string } | { tool: string; id: string; entry: unknown };

/** A reply in the Messages API's streaming format. */
export function sseAnthropic(blocks: Block[]): string {
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  let s = ev('message_start', {
    message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
  });
  blocks.forEach((b, index) => {
    if ('text' in b) {
      s += ev('content_block_start', { index, content_block: { type: 'text', text: '' } });
      s += ev('content_block_delta', { index, delta: { type: 'text_delta', text: b.text } });
    } else {
      s += ev('content_block_start', { index, content_block: { type: 'tool_use', id: b.id, name: b.tool, input: {} } });
      s += ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.entry) } });
    }
    s += ev('content_block_stop', { index });
  });
  const end = blocks.some((b) => 'tool' in b) ? 'tool_use' : 'end_turn';
  s += ev('message_delta', { delta: { stop_reason: end, stop_sequence: null }, usage: { output_tokens: 10 } });
  return s + ev('message_stop', {});
}

/** A reply in the Responses API's streaming format. */
export function sseOpenAI(blocks: Block[]): string {
  let seq = 0;
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: seq++, ...data })}\n\n`;
  const answer = (status: string, output: object[]) => ({
    id: 'resp_test', object: 'response', created_at: 0, status, model: 'gpt-6.2-sol', output, error: null, incomplete_details: null,
    instructions: null, metadata: {}, parallel_tool_calls: true, temperature: 1, tool_choice: 'auto', tools: [], top_p: 1,
  });
  const finals: object[] = [];
  let s = ev('response.created', { response: answer('in_progress', []) });
  blocks.forEach((b, output_index) => {
    if ('text' in b) {
      const item_id = `msg_${output_index}`;
      const part = { type: 'output_text', text: b.text, annotations: [], logprobs: [] };
      const item = { id: item_id, type: 'message', role: 'assistant', status: 'completed', content: [part] };
      s += ev('response.output_item.added', { output_index, item: { ...item, status: 'in_progress', content: [] } });
      s += ev('response.content_part.added', { item_id, output_index, content_index: 0, part: { ...part, text: '' } });
      s += ev('response.output_text.delta', { item_id, output_index, content_index: 0, delta: b.text, logprobs: [] });
      s += ev('response.output_text.done', { item_id, output_index, content_index: 0, text: b.text, logprobs: [] });
      s += ev('response.content_part.done', { item_id, output_index, content_index: 0, part });
      s += ev('response.output_item.done', { output_index, item });
      finals.push(item);
    } else {
      const item_id = `fc_${output_index}`;
      const args = JSON.stringify(b.entry);
      const item = { id: item_id, type: 'function_call', call_id: b.id, name: b.tool, arguments: args, status: 'completed' };
      s += ev('response.output_item.added', { output_index, item: { ...item, arguments: '', status: 'in_progress' } });
      s += ev('response.function_call_arguments.delta', { item_id, output_index, delta: args });
      s += ev('response.function_call_arguments.done', { item_id, output_index, arguments: args, name: b.tool });
      s += ev('response.output_item.done', { output_index, item });
      finals.push(item);
    }
  });
  return s + ev('response.completed', { response: answer('completed', finals) });
}

/** A reply in the Chat Completions API's streaming format; `end` is its finish_reason, worked out if not given. */
export function sseChat(blocks: Block[], end?: string): string {
  const chunk = (delta: object, finish_reason: string | null = null) =>
    `data: ${JSON.stringify({ id: 'chatcmpl_test', object: 'chat.completion.chunk', created: 0, model: 'test-model', choices: [{ index: 0, delta, finish_reason, logprobs: null }] })}\n\n`;
  let s = chunk({ role: 'assistant', content: '' });
  let index = 0;
  for (const b of blocks) {
    if ('text' in b) s += chunk({ content: b.text });
    else {
      const args = JSON.stringify(b.entry);
      // The arguments arrive in pieces, as they are written.
      s += chunk({ tool_calls: [{ index, id: b.id, type: 'function', function: { name: b.tool, arguments: args.slice(0, 5) } }] });
      s += chunk({ tool_calls: [{ index, function: { arguments: args.slice(5) } }] });
      index++;
    }
  }
  s += chunk({}, end ?? (index ? 'tool_calls' : 'stop'));
  return s + 'data: [DONE]\n\n';
}
