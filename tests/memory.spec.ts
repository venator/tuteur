import { test, expect } from '@playwright/test';
// The test site, given to tuteur first, as a site's CMS page gives its own.
import './site';
import { asNow, search, titleOf, type Archive } from '../src/assistant/memory';
import type { Bubble } from '../src/assistant/conversation.svelte';

// The search of past conversations the model can call (search(), src/assistant/memory.ts), without a browser.

const archive = (id: number, start: string, bubbles: Bubble[]): Archive => ({
  id,
  start,
  end: start,
  model: 'anthropic/claude-sonnet-5-5',
  title: titleOf(bubbles),
  bubbles,
  attachments: [],
});

const ARCHIVES = [
  archive(2, '2026-12-05T10:00:00Z', [
    { kind: 'owner', text: 'Add the Saturday morning class at the café.' },
    { kind: 'assistant', text: 'Done: the class at the café is on the Classes page.' },
  ]),
  archive(1, '2026-11-20T09:30:00Z', [
    { kind: 'owner', text: 'Put the kiln photo at the top of the About page.' },
    { kind: 'action', text: 'Adds the photo « kiln-2026 »' },
    { kind: 'error', text: 'Kiln: the connection failed.' },
    { kind: 'assistant', text: 'The kiln photo is at the top of the About page.' },
  ]),
];

test('finds the passages, whatever their accents and capitals, with the message before', () => {
  const r = search(ARCHIVES, 'Kiln ABOUT');
  const passages = r.split('\n\n');
  expect(passages[0]).toMatch(/^Conversation of 20 November 2026 at \d+:\d+ \("Put the kiln photo at the top of the About page\."\):/);
  expect(passages[0]).toContain('  Lou: Put the kiln photo');
  // The model's answer comes with the message it answered.
  expect(passages.some((p) => p.includes('Action: Adds the photo') && p.includes('Assistant: The kiln photo'))).toBe(true);
  // A failure is not a passage.
  expect(r).not.toContain('the connection failed');
  expect(search(ARCHIVES, 'cafe')).toContain('Lou: Add the Saturday morning class at the café.');
});

test('without words, the list of the conversations; nothing found, or nothing kept, says so', () => {
  expect(search(ARCHIVES, ' ')).toMatch(/^2 earlier conversations, the latest first:\n- 5 December 2026 at .+: "Add the Saturday morning class at the café\."\n- 20 November 2026/);
  expect(search(ARCHIVES, 'glaze')).toBe('Nothing about "glaze" in the 2 earlier conversations.');
  expect(search([], 'kiln')).toBe('No earlier conversation on this device.');
});

test('a long message is cut around what is searched for', () => {
  const long = `${'Start of the message. '.repeat(60)}The résumé of the 2025 season is ready.${' More of the message.'.repeat(60)}`;
  const r = search([archive(3, '2026-12-01T08:00:00Z', [{ kind: 'owner', text: long }])], 'resume');
  const line = r.split('\n').find((l) => l.startsWith('  Lou:'))!;
  expect(line).toContain('The résumé of the 2025 season is ready.');
  expect(line.length).toBeLessThan(640);
  expect(line).toMatch(/^  Lou: …/);
  expect(line.endsWith('…')).toBe(true);
});

test("a bubble kept under a kind of earlier versions is the owner's message", () => {
  const kept = [{ kind: 'someone' as Bubble['kind'], text: 'Hello' }, { kind: 'assistant' as const, text: 'Hi' }];
  expect(asNow(kept).map((b) => b.kind)).toEqual(['owner', 'assistant']);
  expect(titleOf(asNow(kept))).toBe('Hello');
});
