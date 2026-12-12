import { test, expect } from '@playwright/test';
import { excerpt } from '../src/assistant/github';

// What the model reads of a failed check's log (excerpt(), src/assistant/github.ts), without a browser.

const h = (text: string) => `2026-12-08T10:00:00.1234567Z ${text}`;

test("keeps the failed step's output, without timestamps or colours", () => {
  const log = [
    '\uFEFF' + h('##[group]Run npm run check'),
    h('npm run check'),
    h('##[endgroup]'),
    h('0 errors'),
    h('##[group]Run npm test'),
    h('npm test'),
    h('shell: /usr/bin/bash -e {0}'),
    h('##[endgroup]'),
    h('\x1b[31m  1) [desktop] › tests/pages.spec.ts:12:3 › la page d’accueil\x1b[39m'),
    h('    Error: contraste insuffisant'),
    h('##[error]Process completed with exit code 1.'),
    h('Post job cleanup.'),
  ].join('\r\n');
  expect(excerpt(log)).toBe(
    ['  1) [desktop] › tests/pages.spec.ts:12:3 › la page d’accueil', '    Error: contraste insuffisant', '##[error]Process completed with exit code 1.'].join('\n'),
  );
});

test('of a long output, keeps the last 200 lines, after the errors reported earlier', () => {
  const lines = [h('##[group]Run npm test'), h('##[endgroup]'), h('##[error]tests/pages.spec.ts:12:3 contraste insuffisant')];
  for (let i = 0; i < 500; i++) lines.push(h(`ligne ${i}`));
  lines.push(h('##[error]Process completed with exit code 1.'));
  const e = excerpt(lines.join('\n')).split('\n');
  expect(e).toHaveLength(202);
  expect(e.slice(0, 2)).toEqual(['##[error]tests/pages.spec.ts:12:3 contraste insuffisant', 'ligne 300']);
  expect(e.at(-1)).toBe('##[error]Process completed with exit code 1.');
});

test("stays short when the lines are long, and without a step's end keeps the end of the log", () => {
  const long = [h('##[group]Run npm test'), h('##[endgroup]'), ...Array.from({ length: 199 }, (_, i) => h(`${i} ${'x'.repeat(200)}`))];
  const e = excerpt([...long, h('##[error]Process completed with exit code 1.')].join('\n'));
  expect(e.length).toBeLessThanOrEqual(15_000);
  expect(e.endsWith('##[error]Process completed with exit code 1.')).toBe(true);
  expect(excerpt([h('un'), h('deux')].join('\n'))).toBe('un\ndeux');
});
