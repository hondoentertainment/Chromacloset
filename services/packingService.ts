// Picks a small set of clothes for a trip that gives a different look each day.
import { Category, type WardrobeItem } from '../types.js';
import { isQuiet, scorePairing } from './stylistLogic.js';

export type TripWeather = 'warm' | 'mild' | 'cold' | 'rain';

export interface Trip {
  name: string;
  days: number;
  weather: TripWeather;
  hasEvening: boolean;
  /** Clothes the person took off the list. */
  leftOut: string[];
  /** Ticked clothes and extras. */
  packed: string[];
}

export interface TripLook {
  label: string;
  itemIds: string[];
}

export interface PackingPlan {
  items: WardrobeItem[];
  looks: TripLook[];
  /** Different top and bottom pairs these clothes allow. */
  pairCount: number;
  extras: string[];
  notes: string[];
}

export const MAX_TRIP_DAYS = 21;

const UNSUITED: Record<TripWeather, RegExp | null> = {
  warm: /\b(sweater|wool|flannel|coat|parka|fleece|puffer|boots?|turtleneck|corduroy|thermal)\b/i,
  mild: null,
  cold: /\b(shorts|sandals?|tank|linen|flip|crop|slides?)\b/i,
  rain: /\b(sandals?|suede|canvas|flip|slides?|espadrilles?)\b/i,
};
const WELCOME: Record<TripWeather, RegExp | null> = {
  warm: /\b(linen|shorts|tee|t-shirt|tank|sandals?|polo)\b/i,
  mild: null,
  cold: /\b(sweater|wool|flannel|coat|parka|fleece|puffer|boots?|turtleneck)\b/i,
  rain: /\b(rain|waterproof|trench|shell|anorak|boots?)\b/i,
};
const SMART = /\b(blazer|oxfords?|dress|trousers|slacks|chinos|heels?|loafers?|silk|blouse|button|suit|derby|chelsea)\b/i;

export const isSmart = (item: WardrobeItem): boolean => SMART.test(item.subcategory);

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Each top works for about two days and each bottom for three, with enough pairs for every day. */
export const capsuleSize = (days: number): { tops: number; bottoms: number } => {
  const bottoms = Math.ceil(days / 3);
  let tops = Math.ceil(days / 2);
  while (tops * bottoms < days) tops += 1;
  return { tops, bottoms };
};

const describeExtras = ({ days, weather }: Pick<Trip, 'days' | 'weather'>): string[] => [
  `${days + 1} sets of underwear`,
  count(days + 1, 'pair') + ' of socks',
  'Sleepwear',
  'Toiletries and medicine',
  'Phone charger',
  ...(weather === 'rain' ? ['Umbrella'] : []),
  ...(weather === 'warm' ? ['Sunscreen and sunglasses'] : []),
  ...(weather === 'cold' ? ['Hat and gloves'] : []),
];

/** Returns null when there is no top or no bottom to work with. */
export const planTrip = (closet: WardrobeItem[], trip: Trip): PackingPlan | null => {
  const { weather, hasEvening } = trip;
  const days = Math.max(1, Math.min(MAX_TRIP_DAYS, Math.round(trip.days)));
  const notes: string[] = [];

  const candidates = (category: Category): WardrobeItem[] => {
    const owned = closet.filter((item) => item.category === category && !trip.leftOut.includes(item.id));
    const suited = owned.filter((item) => !UNSUITED[weather]?.test(item.subcategory));
    return suited.length > 0 ? suited : owned;
  };

  /** Takes the best `size` pieces, counts a repeat of the same garment for less, and keeps one smart piece. */
  const choose = (from: WardrobeItem[], size: number, score: (item: WardrobeItem) => number, keepSmart = hasEvening): WardrobeItem[] => {
    const picked: WardrobeItem[] = [];
    const value = (item: WardrobeItem) =>
      score(item) + (WELCOME[weather]?.test(item.subcategory) ? 2 : 0)
      - 3 * picked.filter((p) => p.subcategory === item.subcategory && p.colorName === item.colorName).length;
    const best = (pool: WardrobeItem[]) => pool.reduce((a, b) => (value(b) > value(a) ? b : a));
    while (picked.length < size && picked.length < from.length) {
      const left = from.filter((item) => !picked.includes(item));
      const smart = left.filter(isSmart);
      const needsSmart = keepSmart && smart.length > 0 && !picked.some(isSmart) && picked.length === size - 1;
      picked.push(best(needsSmart ? smart : left));
    }
    return picked;
  };

  const allTops = candidates(Category.TOP);
  const allBottoms = candidates(Category.BOTTOM);
  if (allTops.length === 0 || allBottoms.length === 0) return null;

  const need = capsuleSize(days);
  const pairing = (top: WardrobeItem, bottom: WardrobeItem) => scorePairing(top, bottom, 'Balanced');
  const bottoms = choose(allBottoms, need.bottoms, (bottom) =>
    sum(allTops.map((top) => pairing(top, bottom))) / allTops.length);
  // With too few bottoms, more tops keep the looks different.
  const topsWanted = Math.max(need.tops, Math.ceil(days / bottoms.length));
  const tops = choose(allTops, topsWanted, (top) =>
    sum(bottoms.map((bottom) => pairing(top, bottom))) / bottoms.length);

  const quiet = (item: WardrobeItem) => (isQuiet(item) ? 1 : 0);
  const shoes = choose(candidates(Category.SHOES), days >= 4 || hasEvening ? 2 : 1, quiet);
  const layers = weather === 'warm' ? [] : choose(candidates(Category.OUTERWEAR), 1, quiet, false);
  const accessories = choose(candidates(Category.ACCESSORIES), 1, quiet);
  // A blazer is worth the space for the evening, and doubles as the only layer in warm weather.
  if (hasEvening && !layers.some(isSmart)) {
    const smartLayer = candidates(Category.OUTERWEAR).find((item) => isSmart(item) && !layers.includes(item));
    if (smartLayer) layers.push(smartLayer);
  }

  const pairs = tops.flatMap((top) => bottoms.map((bottom) => ({ top, bottom, score: pairing(top, bottom) })));
  const wears = new Map<string, number>();
  const used = new Map<typeof pairs[number], number>();
  const looks: TripLook[] = [];
  let yesterday: typeof pairs[number] | undefined;
  const dayShoes = shoes.filter((shoe) => !(hasEvening && shoes.length > 1 && isSmart(shoe) && shoes.some((s) => !isSmart(s))));
  const coat = layers.find((item) => !isSmart(item)) ?? layers[0];

  for (let day = 1; day <= days; day += 1) {
    const worth = (pair: typeof pairs[number]) =>
      pair.score
      - 12 * (used.get(pair) ?? 0)
      - 4 * (wears.get(pair.top.id) ?? 0)
      - 2 * (wears.get(pair.bottom.id) ?? 0)
      - (yesterday?.top === pair.top ? 4 : 0)
      - (yesterday?.bottom === pair.bottom ? 1 : 0);
    const pair = pairs.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    used.set(pair, (used.get(pair) ?? 0) + 1);
    for (const piece of [pair.top, pair.bottom]) wears.set(piece.id, (wears.get(piece.id) ?? 0) + 1);
    yesterday = pair;
    const pieces = [pair.top, pair.bottom, weather === 'warm' ? undefined : coat, dayShoes[(day - 1) % dayShoes.length]];
    looks.push({ label: `Day ${day}`, itemIds: pieces.filter((p) => p !== undefined).map((p) => p.id) });
  }

  if (hasEvening) {
    const smartness = (pair: typeof pairs[number]) => (isSmart(pair.top) ? 4 : 0) + (isSmart(pair.bottom) ? 4 : 0) + pair.score;
    const { top, bottom } = pairs.reduce((a, b) => (smartness(b) > smartness(a) ? b : a));
    const pieces = [top, bottom, layers.find(isSmart), shoes.find(isSmart) ?? shoes[0], accessories[0]];
    looks.push({ label: 'Dressy evening', itemIds: pieces.filter((p) => p !== undefined).map((p) => p.id) });
    if (![top, bottom].some(isSmart)) notes.push('Nothing here is marked as smart, so check the evening look.');
  }

  const mostWorn = Math.max(...tops.map((top) => wears.get(top.id) ?? 0));
  if (mostWorn > 2) notes.push(`Some tops are worn ${mostWorn} times. Plan on washing once.`);
  if (pairs.length < days) notes.push(`These clothes make ${count(pairs.length, 'look')} for ${days} days, so some repeat.`);
  if (shoes.length === 0) notes.push('There are no shoes in your closet yet, so none are on the list.');
  if (layers.length === 0 && (weather === 'cold' || weather === 'rain')) notes.push('There is no jacket or coat in your closet yet, so pack one.');

  const neededTops = tops.filter((top) => looks.some((look) => look.itemIds.includes(top.id)));
  return {
    items: [...neededTops, ...bottoms, ...layers, ...shoes, ...accessories],
    looks,
    pairCount: neededTops.length * bottoms.length,
    extras: describeExtras({ days, weather }),
    notes,
  };
};
