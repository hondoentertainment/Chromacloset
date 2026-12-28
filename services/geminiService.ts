import type { WardrobeItem } from '../types.js';
import { callAi } from './aiClient.js';

export type DetectedItem = Partial<WardrobeItem> & { box_2d?: number[] };

export const analyzeClosetImage = async (image: string): Promise<DetectedItem[]> => {
  const { items } = await callAi<{ items: unknown }>('scan', { image });
  return Array.isArray(items) ? items : [];
};

export const processQRCode = async (image: string): Promise<DetectedItem | null> =>
  (await callAi<{ item: DetectedItem | null }>('tag', { image })).item;

export const generateClosetIcon = async (vibe: string, colors: string): Promise<string> =>
  (await callAi<{ image: string }>('icon', { vibe, colors })).image;
