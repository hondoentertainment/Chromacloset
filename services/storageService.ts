import type { Trip } from './packingService.js';
import type { OutfitRecommendation, ScanResult, WardrobeItem } from '../types.js';

export const STORAGE_KEYS = {
  items: 'chromacloset_items',
  scans: 'chromacloset_scans',
  totalScannedCount: 'chromacloset_total_scanned',
  closetIcon: 'chromacloset_brand_icon',
  savedOutfits: 'chromacloset_saved_outfits',
  trip: 'chromacloset_trip',
} as const;

export interface PersistedClosetState {
  items: WardrobeItem[];
  scans: ScanResult[];
  totalScannedCount: number;
  closetIcon: string | null;
}

const canUseStorage = (): boolean => typeof window !== 'undefined' && typeof localStorage !== 'undefined';

const parseJson = <T>(raw: string | null, fallback: T): T => {
  if (!raw) return fallback;

  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export const loadPersistedClosetState = (): PersistedClosetState => {
  if (!canUseStorage()) {
    return {
      items: [],
      scans: [],
      totalScannedCount: 0,
      closetIcon: null,
    };
  }

  return {
    items: parseJson<WardrobeItem[]>(localStorage.getItem(STORAGE_KEYS.items), []),
    scans: parseJson<ScanResult[]>(localStorage.getItem(STORAGE_KEYS.scans), []),
    totalScannedCount: Number.parseInt(localStorage.getItem(STORAGE_KEYS.totalScannedCount) ?? '0', 10) || 0,
    closetIcon: localStorage.getItem(STORAGE_KEYS.closetIcon),
  };
};

/** Scan history only needs each item's details; the picture is kept once, on the item itself. */
const withoutPictures = (scans: ScanResult[]): ScanResult[] =>
  scans.map((scan) => ({ ...scan, items: scan.items.map((item) => ({ ...item, imageUrl: '' })) }));

/** Returns false when the browser refuses to save, usually because its storage is full. */
const trySave = (save: () => void): boolean => {
  if (!canUseStorage()) return true;
  try {
    save();
    return true;
  } catch (error) {
    console.error('Saving failed:', error instanceof Error ? error.name : error);
    return false;
  }
};

export const savePersistedClosetState = (state: PersistedClosetState): boolean => trySave(() => {
  localStorage.setItem(STORAGE_KEYS.items, JSON.stringify(state.items));
  localStorage.setItem(STORAGE_KEYS.scans, JSON.stringify(withoutPictures(state.scans)));
  localStorage.setItem(STORAGE_KEYS.totalScannedCount, String(state.totalScannedCount));

  if (state.closetIcon) {
    localStorage.setItem(STORAGE_KEYS.closetIcon, state.closetIcon);
  } else {
    localStorage.removeItem(STORAGE_KEYS.closetIcon);
  }
});

export const loadSavedOutfits = (): OutfitRecommendation[] => {
  if (!canUseStorage()) return [];
  const parsed = parseJson<OutfitRecommendation[]>(localStorage.getItem(STORAGE_KEYS.savedOutfits), []);
  return Array.isArray(parsed) ? parsed : [];
};

export const saveSavedOutfits = (savedOutfits: OutfitRecommendation[]): boolean =>
  trySave(() => localStorage.setItem(STORAGE_KEYS.savedOutfits, JSON.stringify(savedOutfits)));

export const loadTrip = (): Trip | null => {
  if (!canUseStorage()) return null;
  const trip = parseJson<Trip | null>(localStorage.getItem(STORAGE_KEYS.trip), null);
  const isUsable = trip && Number.isFinite(trip.days) && Array.isArray(trip.leftOut) && Array.isArray(trip.packed);
  return isUsable ? trip : null;
};

export const saveTrip = (trip: Trip | null): boolean => trySave(() => {
  if (trip) localStorage.setItem(STORAGE_KEYS.trip, JSON.stringify(trip));
  else localStorage.removeItem(STORAGE_KEYS.trip);
});

export const clearClosetStorage = () => {
  if (!canUseStorage()) return;

  Object.values(STORAGE_KEYS).forEach((key) => {
    localStorage.removeItem(key);
  });
};
