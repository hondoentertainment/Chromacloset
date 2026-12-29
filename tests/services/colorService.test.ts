import test from 'node:test';
import assert from 'node:assert/strict';
import { describeColor, findDominantColor } from '../../services/colorService.js';

test('describeColor uses everyday names', () => {
  const expected: Array<[string, string, string]> = [
    ['#ffffff', 'White', 'White'],
    ['#0a0a0a', 'Black', 'Black'],
    ['#808080', 'Gray', 'Gray'],
    ['#1b2a49', 'Blue', 'Navy'],
    ['#2f4a6d', 'Blue', 'Blue'],
    ['#c3a982', 'Neutral', 'Tan'],
    ['#f5e9d0', 'Neutral', 'Cream'],
    ['#4a2c1a', 'Brown', 'Espresso'],
    ['#4b5a2a', 'Green', 'Olive'],
    ['#c8102e', 'Red', 'Red'],
    ['#ff69b4', 'Pink', 'Pink'],
    ['#ffd700', 'Yellow', 'Yellow'],
    ['#7b3fa0', 'Purple', 'Purple'],
    ['#ff7f0e', 'Orange', 'Orange'],
  ];
  for (const [hex, colorFamily, colorName] of expected) {
    assert.deepEqual(describeColor(hex), { colorFamily, colorName }, hex);
  }
});

const paint = (size: number, colorAt: (x: number, y: number) => number[]) => {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) pixels.set([...colorAt(x, y), 255], (y * size + x) * 4);
  }
  return pixels;
};

test('findDominantColor ignores the background around a garment', () => {
  // A narrow red garment on a white bed: most of the picture is white.
  const pixels = paint(50, (x, y) => (x > 18 && x < 32 && y > 8 && y < 42 ? [200, 16, 46] : [250, 250, 250]));
  assert.equal(findDominantColor(pixels, 50, 50), '#c8102e');
});

test('findDominantColor handles a garment that fills the photo', () => {
  assert.equal(findDominantColor(paint(20, () => [27, 42, 73]), 20, 20), '#1b2a49');
});
