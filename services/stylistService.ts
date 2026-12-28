import { WardrobeItem, OutfitRecommendation, WardrobeGap, StylePersona, Category, PatternType, AgentMode, ChatMessage } from "../types.js";
import { AGENT_MODE_CONFIG, AI_RUNTIME_PROFILE } from "./aiConfig.js";
import { callAi, isAiAvailable } from "./aiClient.js";
import { prioritizeClosetGaps } from "./productionReadinessService.js";
import { getWeatherFocus, normalizeOutfits } from "./stylistLogic.js";

const QUIET_FAMILIES = ['Neutral', 'Black', 'White', 'Gray', 'Brown'];
const isQuiet = (item: WardrobeItem) => QUIET_FAMILIES.includes(item.colorFamily) || item.colorName === 'Navy';
const isPatterned = (item: WardrobeItem) => item.patternType !== PatternType.SOLID;

const scorePairing = (top: WardrobeItem, bottom: WardrobeItem, agentMode: AgentMode): number => {
  let score = 0;
  const quietCount = [top, bottom].filter(isQuiet).length;
  score += agentMode === 'Editorial' ? 2 - quietCount : quietCount;
  if (top.colorFamily === bottom.colorFamily) score -= 1;
  if (isPatterned(top) && isPatterned(bottom)) score -= 3;
  else if (isPatterned(top) || isPatterned(bottom)) score += agentMode === 'Precision' ? -1 : 1;
  return score;
};

const explainPairing = (top: WardrobeItem, bottom: WardrobeItem): string => {
  if (isPatterned(top) !== isPatterned(bottom)) return 'One pattern with one plain piece keeps the look calm.';
  if (isQuiet(top) && isQuiet(bottom)) return 'Both pieces are neutral, so shoes or an accessory can carry the color.';
  if (isQuiet(top) || isQuiet(bottom)) return 'A neutral piece lets the colored one stand out.';
  return top.colorFamily === bottom.colorFamily
    ? 'Two shades of one color look deliberate when one is clearly darker.'
    : 'Two colors is enough here. Keep shoes and layers neutral.';
};

/** Looks built from color and category rules, used when AI is off or fails. */
export const buildFallbackOutfits = (
  items: WardrobeItem[],
  occasion: string,
  persona: StylePersona,
  weather?: string,
  agentMode: AgentMode = 'Balanced'
): OutfitRecommendation[] => {
  const tops = items.filter((item) => item.category === Category.TOP);
  const bottoms = items.filter((item) => item.category === Category.BOTTOM);
  const outerwear = items.filter((item) => item.category === Category.OUTERWEAR);
  const shoes = items.filter((item) => item.category === Category.SHOES);
  const accessories = items.filter((item) => item.category === Category.ACCESSORIES);
  const weatherFocus = getWeatherFocus(weather);
  const wantsLayer = weatherFocus === 'cold' || weatherFocus === 'rain';
  const batch = Date.now();

  const pairs = tops
    .flatMap((top) => bottoms.map((bottom) => ({ top, bottom, score: scorePairing(top, bottom, agentMode) })))
    .sort((a, b) => b.score - a.score);

  // Prefer three looks that share as little as possible.
  const picked: typeof pairs = [];
  while (picked.length < 3 && picked.length < pairs.length) {
    const reuse = (pair: typeof pairs[number]) =>
      picked.filter((p) => p.top.id === pair.top.id).length * 3 + picked.filter((p) => p.bottom.id === pair.bottom.id).length * 2;
    const next = pairs
      .filter((pair) => !picked.includes(pair))
      .sort((a, b) => (b.score - reuse(b)) - (a.score - reuse(a)))[0];
    picked.push(next);
  }

  return picked.map(({ top, bottom }, index) => {
    const pieces = [top, bottom];
    if (outerwear.length > 0 && (wantsLayer || (weatherFocus === 'mild' && index % 2 === 0))) pieces.push(outerwear[index % outerwear.length]);
    if (shoes.length > 0) pieces.push(shoes[index % shoes.length]);
    if (accessories.length > 0 && weatherFocus !== 'rain') pieces.push(accessories[index % accessories.length]);

    return {
      id: `fallback-${batch}-${index}`,
      title: `${top.colorName} ${top.subcategory} with ${bottom.colorName} ${bottom.subcategory}`,
      description: `For ${occasion.toLowerCase()}: ${pieces.map((piece) => `${piece.colorName} ${piece.subcategory}`.toLowerCase()).join(', ')}.`,
      stylistTip: explainPairing(top, bottom),
      itemIds: pieces.map((piece) => piece.id),
      occasion,
      styleVibe: persona,
      weatherFocus,
      generationSource: 'fallback' as const,
      generationVersion: AI_RUNTIME_PROFILE.outfitGeneration.promptVersion,
    };
  });
};

export const getActiveStylistProfile = (agentMode: AgentMode) => ({
  agentMode,
  title: AGENT_MODE_CONFIG[agentMode].title,
  description: AGENT_MODE_CONFIG[agentMode].description,
  promptVersion: AI_RUNTIME_PROFILE.outfitGeneration.promptVersion,
  chatPromptVersion: AI_RUNTIME_PROFILE.stylistChat.promptVersion,
  generationModel: AI_RUNTIME_PROFILE.outfitGeneration.model,
  chatModel: AI_RUNTIME_PROFILE.stylistChat.model,
  timeoutMs: AI_RUNTIME_PROFILE.outfitGeneration.timeoutMs,
  fallbackStrategy: 'deterministic_capsule_builder',
});

export const generateOutfits = async (
  items: WardrobeItem[],
  occasion: string,
  persona: StylePersona,
  weather?: string,
  agentMode: AgentMode = 'Balanced'
): Promise<OutfitRecommendation[]> => {
  if (items.length < 2) return [];
  if (!(await isAiAvailable())) return buildFallbackOutfits(items, occasion, persona, weather, agentMode);

  try {
    const { outfits } = await callAi<{ outfits: OutfitRecommendation[] }>('outfits', {
      items: items.map((i) => ({ id: i.id, desc: `${i.colorName} ${i.subcategory} (${i.category})`, family: i.colorFamily })),
      occasion,
      persona,
      weather,
      agentMode,
    });
    // The model numbers its looks 1, 2, 3 each time, which would clash with saved looks.
    const batch = Date.now();
    const normalized = normalizeOutfits(outfits, items, weather).map((outfit, index) => ({
      ...outfit,
      id: `look-${batch}-${index}`,
      generationSource: 'model' as const,
      generationVersion: AI_RUNTIME_PROFILE.outfitGeneration.promptVersion,
    }));
    return normalized.length > 0 ? normalized : buildFallbackOutfits(items, occasion, persona, weather, agentMode);
  } catch (error) {
    console.error("Stylist Error:", error);
    return buildFallbackOutfits(items, occasion, persona, weather, agentMode);
  }
};

export const sendStylingMessage = async (
  messages: ChatMessage[],
  items: WardrobeItem[],
  persona: StylePersona,
  agentMode: AgentMode,
): Promise<string> => {
  const { text } = await callAi<{ text: string }>('chat', {
    messages,
    items: items.map((i) => ({ desc: `${i.colorName} ${i.subcategory}` })),
    persona,
    agentMode,
  });
  return text;
};

export const searchForGapItems = (gap: WardrobeGap) =>
  callAi<{ text: string; sources: Array<{ uri: string; title: string }> }>('shop', {
    color: gap.suggestedColor,
    itemType: gap.itemType,
  });

export const analyzeWardrobeGaps = async (items: WardrobeItem[]): Promise<WardrobeGap[]> => {
  if (items.length === 0) return [];
  const localGaps = prioritizeClosetGaps(items).filter((gap) => gap.priority !== 'low').slice(0, 3);
  if (!(await isAiAvailable())) return localGaps;

  try {
    const { gaps } = await callAi<{ gaps: WardrobeGap[] }>('gaps', {
      items: items.map((i) => ({ category: i.category, type: i.subcategory, color: i.colorName, family: i.colorFamily })),
    });
    return gaps;
  } catch (error) {
    console.error('Wardrobe gap analysis error:', error);
    return localGaps;
  }
};
