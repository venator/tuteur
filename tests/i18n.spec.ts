import { test, expect } from '@playwright/test';
import { WORDS, cmsLanguageOf, wordsFor } from '../src/assistant/i18n';

// The tab's languages: each one's words, and which one a language tag gets.

test('a language tag gets its language, or English', () => {
  expect(wordsFor('fr-FR')).toBe(WORDS.fr);
  expect(wordsFor('FR')).toBe(WORDS.fr);
  expect(wordsFor('fr-CA,fr;q=0.9,en;q=0.8')).toBe(WORDS.fr);
  expect(wordsFor('en-GB')).toBe(WORDS.en);
  expect(wordsFor('pt-BR')).toBe(WORDS.en);
  expect(wordsFor('')).toBe(WORDS.en);
  expect(wordsFor(null)).toBe(WORDS.en);
});

test("the CMS's language: the one picked in Sveltia's settings, else the browser's", () => {
  // Sveltia saves « auto » until someone picks a language: the browser's then.
  expect(cmsLanguageOf('{"locale":"auto","theme":"auto"}', ['fr-FR', 'en'])).toBe('fr-FR');
  expect(cmsLanguageOf(null, ['fr-FR'])).toBe('fr-FR');
  expect(cmsLanguageOf('not json', ['fr'])).toBe('fr');
  expect(cmsLanguageOf('{"locale":"de"}', ['fr-FR'])).toBe('de');
  expect(cmsLanguageOf('{"locale":"pt-BR"}', ['fr-FR'])).toBe('pt-BR');
  expect(wordsFor(cmsLanguageOf('{"locale":"auto"}', ['fr-FR']))).toBe(WORDS.fr);
});

test('every language has the same words, none empty', () => {
  const keys = (o: object, at = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${at}${k}.`) : [`${at}${k}`]));
  const leaves = (o: object): unknown[] => Object.values(o).flatMap((v) => (v && typeof v === 'object' ? leaves(v) : [v]));
  for (const [lang, words] of Object.entries(WORDS)) {
    expect(keys(words).sort(), lang).toEqual(keys(WORDS.en).sort());
    expect(leaves(words).filter((v) => v === ''), lang).toEqual([]);
  }
});
