// The colour measures of the Assistant's tools (src/assistant/colors.ts): contrast as WCAG 2 and axe compute it, and
// the main colours of an image. Plain functions; the canvas parts run in the CMS tests (assistant.spec.ts).
import { expect, test } from '@playwright/test';
import { WHITE, write, hex, main, reportFailure, type Rgb } from '../src/assistant/colors';

/** The site's ink (src/tuteur/site.ts). */
const INK: Rgb = [0x1f, 0x1d, 0x1b];

test('the contrast, rounded down as the thresholds require', () => {
  expect(write(reportFailure([0, 0, 0], WHITE))).toBe('21.00:1');
  expect(write(reportFailure(WHITE, WHITE))).toBe('1.00:1');
  // The house wine and ink on white; the order of the two colours doesn't matter.
  expect(write(reportFailure([0x7b, 0x2d, 0x26], WHITE))).toBe('9.35:1');
  expect(write(reportFailure(WHITE, INK))).toBe('16.80:1');
  // A label's yellow on its pale ground can't carry text; its dark gold can, on white.
  expect(reportFailure([0xd4, 0xbd, 0x3c], [0xfa, 0xf6, 0xde])).toBeLessThan(3);
  expect(write(reportFailure([0x7a, 0x6a, 0x12], WHITE))).toBe('5.38:1');
  // 4.499 is below 4.5: never written as passing.
  expect(write(4.499)).toBe('4.49:1');
});

test("an image's main colours, a small bright spot included", () => {
  // 70 % pale paper, 25 % yellow, 5 % red, each with a little noise, and transparent pixels left out.
  const pixels: number[] = [];
  const add = (c: Rgb, n: number) => {
    for (let i = 0; i < n; i++) pixels.push(...c.map((x) => Math.max(0, Math.min(255, x + ((i * 7) % 5) - 2))), 255);
  };
  add([0xfa, 0xf6, 0xde], 700);
  add([0xd4, 0xbd, 0x3c], 250);
  add([0xc0, 0x31, 0x3b], 50);
  for (let i = 0; i < 100; i++) pixels.push(0, 0, 0, 0);
  const tints = main(new Uint8ClampedArray(pixels));
  expect(tints.map((t) => Math.round(t.part * 100))).toEqual([70, 25, 5]);
  const near = (a: Rgb, b: Rgb) => Math.max(...a.map((x, i) => Math.abs(x - b[i]))) <= 2;
  expect(near(tints[0].rgb, [0xfa, 0xf6, 0xde]), hex(tints[0].rgb)).toBe(true);
  expect(near(tints[1].rgb, [0xd4, 0xbd, 0x3c]), hex(tints[1].rgb)).toBe(true);
  expect(near(tints[2].rgb, [0xc0, 0x31, 0x3b]), hex(tints[2].rgb)).toBe(true);
  expect(main(new Uint8ClampedArray([0, 0, 0, 0]))).toEqual([]);
});
