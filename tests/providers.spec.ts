import { test, expect } from '@playwright/test';
import { anthropicAdapter } from '../src/assistant/providers/anthropic';
import { responsesAdapter } from '../src/assistant/providers/openai-responses';
import { chatAdapter } from '../src/assistant/providers/openai-chat';
import type { Adapter, AdapterOptions } from '../src/assistant/providers/common';
import { sseAnthropic, sseChat, sseOpenAI, type Block } from './stream';

// The three formats' adapters (src/assistant/providers/), without a browser: a conversation of two turns with a tool
// call, against scripted replies. What each sends, with the original provider (complet) and with a compatible one; the
// browser test (assistant.spec.ts) runs the Anthropic and Responses ones inside the real CMS.

const ADDRESS = 'https://www.example.org/api/assistant/trial';
// Out of order on purpose: the adapters sort them by name, which keeps the cached part of a request the same.
const TOOLS = [
  {
    name: 'write_file',
    description: 'Writes a file.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
  },
  {
    name: 'read_file',
    description: 'Reads a file.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
  },
];
const PHOTO = { type: 'image/jpeg' as const, base64: '/9j/AAAA' };
const CALL: Block = { tool: 'read_file', id: 'call_1', entry: { path: 'src/content/pages/en/home.yaml' } };

/** Runs the two turns; returns what reached the relay and what the adapter made of the replies. */
async function conversation(
  create: (o: AdapterOptions) => Adapter,
  sse: (b: Block[]) => string,
  complete: boolean,
) {
  const sends: { url: string; headers: Headers; body: any }[] = [];
  const answers = [sse([{ text: 'Reading the page.' }, CALL]), sse([{ text: 'Done.' }])];
  const a = create({
    model: 'test-model',
    instructions: 'Consignes.',
    tools: TOOLS,
    address: ADDRESS,
    complete,
    token: () => 'jeton-github',
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      sends.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
      return new Response(answers.shift(), { headers: { 'content-type': 'text/event-stream' } });
    }) as typeof fetch,
  });
  const signal = new AbortController().signal;
  let text = '';
  a.user('What is the tagline?', [PHOTO]);
  const first = await a.turn({ onText: (d) => (text += d), signal });
  a.results([{ id: 'call_1', content: 'tagline: Handmade pottery', error: false }]);
  const second = await a.turn({ onText: (d) => (text += d), signal });
  return { sends, first, second, text };
}

/** What every format must do: the tool call read, the turn ended, the text streamed, the token sent to the relay. */
function shared(r: Awaited<ReturnType<typeof conversation>>, path: string) {
  expect(r.first).toEqual({ end: 'tools', calls: [{ id: 'call_1', name: 'read_file', entry: { path: 'src/content/pages/en/home.yaml' } }] });
  expect(r.second).toEqual({ end: 'done', calls: [] });
  expect(r.text).toBe('Reading the page.Done.');
  expect(r.sends.map((e) => e.url)).toEqual([ADDRESS + path, ADDRESS + path]);
  for (const e of r.sends) expect(e.headers.get('x-forge-token')).toBe('jeton-github');
  for (const e of r.sends) expect(e.body.model).toBe('test-model');
}

test('Messages (Anthropic): the tools, and what only Anthropic takes', async () => {
  const r = await conversation(anthropicAdapter, sseAnthropic, true);
  shared(r, '/v1/messages');
  const [un, two] = r.sends.map((e) => e.body);
  expect(un).toMatchObject({ max_tokens: 16000, thinking: { type: 'adaptive' }, cache_control: { type: 'ephemeral' } });
  expect(un.tools.map((t: any) => t.name)).toEqual(['read_file', 'write_file']);
  expect(un.tools.every((t: any) => t.eager_input_streaming === true)).toBe(true);
  expect(un.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: PHOTO.base64 } });
  // The second request is the first, then the reply and the tool's result.
  expect(two.messages.slice(0, un.messages.length)).toEqual(un.messages);
  expect(two.messages.at(-1).content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'call_1', is_error: false });

  const compatible = (await conversation(anthropicAdapter, sseAnthropic, false)).sends[0].body;
  expect(compatible.thinking).toBeUndefined();
  expect(compatible.cache_control).toBeUndefined();
  expect(compatible.tools.some((t: any) => 'eager_input_streaming' in t)).toBe(false);
});

test('Messages (Anthropic): the earlier reasoning refused, after a new version of the site', async () => {
  const refusal = (message: string) =>
    new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  const SEALED =
    'messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. ' +
    'Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to "drop_block".';
  // A conversation taken up from the device: the model had thought before answering, and before calling a tool.
  const history = () => [
    { role: 'user', content: [{ type: 'text', text: 'Bonjour' }] },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Lou says hello.', signature: 'seal-1' },
        { type: 'text', text: 'Hello Lou.' },
      ],
    },
    { role: 'user', content: [{ type: 'text', text: 'Lisez l’accueil.' }] },
    { role: 'assistant', content: [{ type: 'redacted_thinking', data: 'encrypted' }, { type: 'tool_use', id: 'call_0', name: 'read_file', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_0', content: 'tagline: Handmade pottery' }] },
    { role: 'assistant', content: [{ type: 'thinking', thinking: 'Cut short.', signature: 'seal-2' }] },
  ];
  const trial = async (answers: Response[]) => {
    const sends: any[] = [];
    const a = anthropicAdapter({
      model: 'test-model',
      instructions: 'Consignes.',
      tools: TOOLS,
      address: ADDRESS,
      complete: true,
      token: () => 'jeton-github',
      history: history(),
      fetch: (async (_: unknown, init?: RequestInit) => {
        sends.push(JSON.parse(String(init?.body)));
        return answers.shift()!;
      }) as typeof fetch,
    });
    a.user('Et maintenant ?', []);
    const turn = a.turn({ onText: () => {}, signal: new AbortController().signal });
    return { a, sends, turn };
  };

  // Refused once: asked again without any thinking block, the rest of the history unchanged.
  const ok = await trial([refusal(SEALED), new Response(sseAnthropic([{ text: 'There.' }]), { headers: { 'content-type': 'text/event-stream' } })]);
  expect(await ok.turn).toEqual({ end: 'done', calls: [] });
  expect(ok.sends).toHaveLength(2);
  expect(ok.sends[0].messages).toEqual([...history(), { role: 'user', content: [{ type: 'text', text: 'Et maintenant ?' }] }]);
  expect(ok.sends[1].messages.slice(0, 6)).toEqual([
    history()[0],
    { role: 'assistant', content: [{ type: 'text', text: 'Hello Lou.' }] },
    history()[2],
    { role: 'assistant', content: [{ type: 'tool_use', id: 'call_0', name: 'read_file', input: {} }] },
    history()[4],
    { role: 'assistant', content: [{ type: 'text', text: '…' }] },
  ]);
  // The device keeps the history without them, so it happens once.
  expect(JSON.stringify(ok.a.history())).not.toMatch(/thinking/);

  // Refused again, or refused for another reason: the owner reads the error, and nothing is asked for a third time.
  const two = await trial([refusal(SEALED), refusal(SEALED)]);
  await expect(two.turn).rejects.toThrow(/bound to a different conversation/);
  expect(two.sends).toHaveLength(2);
  const other = await trial([refusal('prompt is too long: 250000 tokens > 200000 maximum')]);
  await expect(other.turn).rejects.toThrow(/prompt is too long/);
  expect(other.sends).toHaveLength(1);
  expect(JSON.stringify(other.a.history())).toMatch(/seal-1/);
});

test('Responses (OpenAI): the tools, no copy kept, the encrypted reasoning for OpenAI only', async () => {
  const r = await conversation(responsesAdapter, sseOpenAI, true);
  shared(r, '/responses');
  const [un, two] = r.sends.map((e) => e.body);
  expect(un).toMatchObject({ store: false, max_output_tokens: 16000, include: ['reasoning.encrypted_content'], instructions: 'Consignes.' });
  expect(un.tools.every((t: any) => t.strict === true)).toBe(true);
  expect(two.input.slice(0, un.input.length)).toEqual(un.input);
  expect(two.input.at(-1)).toEqual({ type: 'function_call_output', call_id: 'call_1', output: 'tagline: Handmade pottery' });

  const compatible = (await conversation(responsesAdapter, sseOpenAI, false)).sends[0].body;
  expect(compatible.store).toBe(false);
  expect(compatible.include).toBeUndefined();
  expect(compatible.tools.every((t: any) => t.strict === false)).toBe(true);
});

test('Chat Completions (OpenAI-compatible): the tools, and the conversation sent whole', async () => {
  const r = await conversation(chatAdapter, sseChat, false);
  shared(r, '/chat/completions');
  const [un, two] = r.sends.map((e) => e.body);
  // The fields every compatible provider knows, and nothing it might refuse.
  expect(un).toMatchObject({ max_tokens: 16000, stream: true });
  expect(un.max_completion_tokens).toBeUndefined();
  expect(un.store).toBeUndefined();
  expect(un.tools[0]).toEqual({ type: 'function', function: { name: 'read_file', description: 'Reads a file.', parameters: TOOLS[1].parameters } });
  expect(un.messages[0]).toEqual({ role: 'system', content: 'Consignes.' });
  expect(un.messages[1].content).toEqual([
    { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${PHOTO.base64}` } },
    { type: 'text', text: 'What is the tagline?' },
  ]);
  expect(two.messages.slice(0, un.messages.length)).toEqual(un.messages);
  // The reply as the API takes it back, the tool call's arguments whole, then the tool's result.
  expect(two.messages.at(-2)).toEqual({
    role: 'assistant',
    content: 'Reading the page.',
    tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'read_file', arguments: JSON.stringify((CALL as any).entry) } }],
  });
  expect(two.messages.at(-1)).toEqual({ role: 'tool', tool_call_id: 'call_1', content: 'tagline: Handmade pottery' });

  const openai = (await conversation(chatAdapter, sseChat, true)).sends[0].body;
  expect(openai.max_completion_tokens).toBe(16000);
  expect(openai.max_tokens).toBeUndefined();
  expect(openai.tools.every((t: any) => t.function.strict === true)).toBe(true);
});

test('Chat Completions: a reply cut short or refused', async () => {
  for (const [end, expected] of [
    ['length', 'truncated'],
    ['content_filter', 'refused'],
  ] as const) {
    const a = chatAdapter({
      model: 'test-model',
      instructions: 'Consignes.',
      tools: TOOLS,
      address: ADDRESS,
      complete: false,
      token: () => 'jeton-github',
      fetch: (async () => new Response(sseChat([{ text: 'Start…' }], end), { headers: { 'content-type': 'text/event-stream' } })) as typeof fetch,
    });
    a.user('Bonjour', []);
    expect((await a.turn({ onText: () => {}, signal: new AbortController().signal })).end).toBe(expected);
  }
});

test('an image shown by a tool: in its result, or just after for Chat Completions', async () => {
  const LOGO = { type: 'image/jpeg' as const, base64: '/9j/BBBB' };
  const suite = async (create: (o: AdapterOptions) => Adapter, sse: (b: Block[]) => string) => {
    const sends: any[] = [];
    const answers = [sse([CALL]), sse([{ text: 'I can see it.' }])];
    const a = create({
      model: 'test-model',
      instructions: 'Consignes.',
      tools: TOOLS,
      address: ADDRESS,
      complete: false,
      token: () => 'jeton-github',
      fetch: (async (_: unknown, init?: RequestInit) => {
        sends.push(JSON.parse(String(init?.body)));
        return new Response(answers.shift(), { headers: { 'content-type': 'text/event-stream' } });
      }) as typeof fetch,
    });
    const signal = new AbortController().signal;
    a.user('Look at the logo.', []);
    await a.turn({ onText: () => {}, signal });
    a.results([{ id: 'call_1', content: 'The logo.', error: false, images: [LOGO] }]);
    await a.turn({ onText: () => {}, signal });
    return sends[1];
  };

  const anthropic = await suite(anthropicAdapter, sseAnthropic);
  expect(anthropic.messages.at(-1).content[0]).toEqual({
    type: 'tool_result',
    tool_use_id: 'call_1',
    is_error: false,
    content: [
      { type: 'text', text: 'The logo.' },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: LOGO.base64 } },
    ],
  });

  const responses = await suite(responsesAdapter, sseOpenAI);
  expect(responses.input.at(-1)).toEqual({
    type: 'function_call_output',
    call_id: 'call_1',
    output: [
      { type: 'input_text', text: 'The logo.' },
      { type: 'input_image', image_url: `data:image/jpeg;base64,${LOGO.base64}`, detail: 'auto' },
    ],
  });

  // A tool's message takes text only: the image follows, after every result of the turn.
  const chat = await suite(chatAdapter, sseChat);
  expect(chat.messages.at(-2)).toEqual({ role: 'tool', tool_call_id: 'call_1', content: 'The logo.' });
  expect(chat.messages.at(-1)).toEqual({
    role: 'user',
    content: [
      { type: 'text', text: 'Images shown by the tools above:' },
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${LOGO.base64}` } },
    ],
  });
});
