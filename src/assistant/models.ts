// The providers and models the CMS's « Assistant » tab offers: the one place to change them. Shared by the tab
// (src/assistant/) and by the relay that holds the API keys (relay.ts), which serves only these models, only
// at these addresses, and only for a provider whose key is set.
//
// Each provider speaks one of three formats:
// - 'anthropic': Anthropic's Messages API, also offered by « Anthropic-compatible » providers;
// - 'openai-responses': OpenAI's Responses API;
// - 'openai-chat': the Chat Completions API, which nearly every « OpenAI-compatible » provider offers.
//
// To use another provider, add an entry (or change one): its format, its base URL as its documentation gives it for the
// official SDKs (ANTHROPIC_BASE_URL or OPENAI_BASE_URL; https only, without the final /), the name of the Worker secret
// holding its key, and its model names as the provider writes them. Then set the key, `npx wrangler secret put <key>`,
// and publish. Its name and the models' details are what the owner reads in the list: a detail is one text, or one per
// language the tab speaks (`{ en, fr }`). For example:
//
//   {
//     id: 'mistral',
//     name: 'Mistral',
//     format: 'openai-chat',
//     url: 'https://api.mistral.ai/v1',
//     key: 'MISTRAL_API_KEY',
//     models: [{ id: 'mistral-large-latest', name: 'Mistral Large', detail: 'Mistral, hosted in Europe' }],
//   },
//
// The tab lists only the models of providers whose key is set. A model must read images for the photos the owner attaches,
// and call tools (« function calling »): check both in the provider's documentation.
//
// Prices per million tokens, input / output, in 2026-12: Sonnet 5.5 $2 / $10, Opus 5.5 $4 / $20, GPT-6.2 Sol $2 / $10,
// GPT-6.2 Astra $8 / $40. Anthropic and OpenAI cache the unchanged start of a conversation, which then costs a
// twentieth of that.

export type Format = 'anthropic' | 'openai-responses' | 'openai-chat';

export interface Model {
  /** The model's name in the provider's API. */
  id: string;
  /** As the owner sees it in the list. */
  name: string;
  /** Beside the name, in the tab's language: one text, or one per language, by its code. */
  detail: string | Record<string, string>;
}

export interface Connection {
  /** Lowercase letters, digits and dashes: the relay's address for it is /api/assistant/<id>/…. */
  id: string;
  /** The provider, as the owner reads it in a message. */
  name: string;
  format: Format;
  /** The API's base URL, as the official SDK takes it: https://api.anthropic.com, https://api.openai.com/v1. */
  url: string;
  /** The Worker secret holding the key. */
  key: string;
  /**
   * The format's newer features, which a compatible provider may refuse: adaptive thinking, automatic prompt caching
   * and tool inputs streamed as written ('anthropic'); the model's reasoning carried, encrypted, from one turn to the
   * next ('openai-responses'); strict tool inputs and max_completion_tokens in place of max_tokens ('openai-chat').
   * For the original provider; leave it out for a compatible one, until it is known to accept them.
   */
  complete?: boolean;
  models: Model[];
}

export const CONNECTIONS: Connection[] = [
  {
    id: 'anthropic',
    name: 'Anthropic',
    format: 'anthropic',
    url: 'https://api.anthropic.com',
    key: 'ANTHROPIC_API_KEY',
    complete: true,
    models: [
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', detail: { en: 'Anthropic, recommended', fr: 'Anthropic, conseillé' } },
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', detail: { en: 'Anthropic, more careful, twice the price', fr: 'Anthropic, plus attentif, deux fois plus cher' } },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    format: 'openai-responses',
    url: 'https://api.openai.com/v1',
    key: 'OPENAI_API_KEY',
    complete: true,
    models: [
      { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', detail: 'OpenAI' },
      { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', detail: { en: 'OpenAI, the most capable, four times the price', fr: 'OpenAI, le plus puissant, quatre fois plus cher' } },
    ],
  },
];

/** The model chosen when a conversation starts, as « <provider id>/<model id> »; else the first one available. */
export const DEFAULT_MODEL = 'anthropic/claude-sonnet-5-5';

/** A model as the tab chooses it: its provider and itself, under a key unique across providers. */
export interface Choice {
  key: string;
  connection: Connection;
  model: Model;
}

/** Every model offered, by provider. */
export const choice = (connections = CONNECTIONS): Choice[] =>
  connections.flatMap((connection) => connection.models.map((model) => ({ key: `${connection.id}/${model.id}`, connection, model })));

/** The path each format's SDK calls under the base URL: the relay's address under /api/assistant/<id>, and the provider's. */
export const PATHS: Record<Format, string> = {
  anthropic: '/v1/messages',
  'openai-responses': '/responses',
  'openai-chat': '/chat/completions',
};

/** The most a reply may write, thinking included: the relay refuses a request asking for more. */
export const MAX_OUTPUT = 32000;

