import { Category, PatternType, type WardrobeItem } from '../types.js';
import { describeColor } from './colorService.js';

const SAMPLES: Array<[Category, string, string, PatternType?]> = [
  [Category.TOP, 'oxford shirt', '#f8f8f6'],
  [Category.TOP, 'crew sweater', '#1b2a49'],
  [Category.TOP, 'breton tee', '#e9e6dc', PatternType.STRIPED],
  [Category.TOP, 'flannel shirt', '#8c2f2b', PatternType.PLAID],
  [Category.BOTTOM, 'jeans', '#2f4a6d'],
  [Category.BOTTOM, 'chinos', '#c3a982'],
  [Category.BOTTOM, 'wool trousers', '#3c3c3f'],
  [Category.OUTERWEAR, 'rain jacket', '#4b5a2a'],
  [Category.OUTERWEAR, 'blazer', '#22304f'],
  [Category.SHOES, 'white sneakers', '#f6f6f6'],
  [Category.SHOES, 'chelsea boots', '#4a2c1a'],
  [Category.ACCESSORIES, 'leather belt', '#5a3820'],
];

export const buildSampleCloset = (now = Date.now()): WardrobeItem[] =>
  SAMPLES.map(([category, subcategory, hex, patternType = PatternType.SOLID], index) => ({
    id: `sample-${now}-${index}`,
    category,
    subcategory,
    brand: 'Sample',
    imageUrl: '',
    dominantColorHex: hex,
    paletteHex: [hex],
    ...describeColor(hex),
    patternType,
    confidence: 1,
    createdAt: now,
  }));
