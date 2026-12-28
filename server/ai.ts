// All Gemini calls. The key is read here, on the server, and never reaches the
// browser. Shared by the Vercel function (api/ai.ts) and the dev server.
import type { AgentMode, StylePersona } from '../types.js';
import {
  AGENT_MODE_CONFIG,
  AI_RUNTIME_PROFILE,
  buildBrandIconPrompt,
  buildOutfitGenerationPrompt,
  buildQrExtractionPrompt,
  buildScanAnalysisPrompt,
  buildShoppingPrompt,
  buildStylingChatSystemInstruction,
  buildWardrobeGapPrompt,
} from '../services/aiConfig.js';

export interface AiRequest {
  method: string;
  origin?: string;
  host?: string;
  ip: string;
  body?: unknown;
}

export interface AiReply {
  status: number;
  body: Record<string, unknown>;
}

const MAX_BODY = 4_000_000; // Vercel refuses bodies above 4.5 MB
const MAX_ITEMS = 300;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const PERSONAS: StylePersona[] = ['Minimalist', 'Streetwear', 'Classic Professional', 'Bohemian', 'Quiet Luxury', 'Bold & Eclectic'];

const string = (description?: string) => ({ type: 'STRING', ...(description && { description }) });
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: 'OBJECT', properties, required });
const array = (items: unknown) => ({ type: 'ARRAY', items });

const ITEM_SCHEMA = object(
  {
    category: { ...string(), enum: ['top', 'bottom', 'outerwear', 'shoes', 'accessories'] },
    subcategory: string("Specific type like 't-shirt', 'jeans', 'sneakers'"),
    brand: string("Brand name if visible, otherwise 'Unknown'"),
    dominantColorHex: string('HEX code of the dominant color'),
    colorName: string("Common name for the color like 'Navy', 'Emerald', 'Beige'"),
    colorFamily: string('Neutral, Black, White, Gray, Blue, Green, Red, Pink, Purple, Yellow, Orange or Brown'),
    patternType: { ...string(), enum: ['solid', 'striped', 'plaid', 'floral', 'other'] },
    confidence: { type: 'NUMBER', description: 'Confidence from 0 to 1' },
    box_2d: { ...array({ type: 'NUMBER' }), description: 'Bounding box [ymin, xmin, ymax, xmax] from 0 to 1000' },
  },
  ['category', 'subcategory', 'dominantColorHex', 'colorName', 'colorFamily', 'patternType', 'confidence', 'box_2d'],
);
const OUTFIT_SCHEMA = object({
  id: string(),
  title: string(),
  description: string(),
  stylistTip: string('How to wear this look'),
  itemIds: array(string()),
  occasion: string(),
  styleVibe: string(),
});
const GAP_SCHEMA = object({
  itemType: string(),
  suggestedColor: string(),
  reasoning: string(),
  priority: { ...string(), enum: ['high', 'medium', 'low'] },
});

class BadRequest extends Error {}

const text = (value: unknown, name: string, max = 200): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new BadRequest(`${name} is missing or too long.`);
  return value.trim();
};
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], name: string): T => {
  if (!allowed.includes(value as T)) throw new BadRequest(`${name} is not valid.`);
  return value as T;
};
const manifest = (value: unknown, fields: string[]): Array<Record<string, string>> => {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ITEMS) throw new BadRequest('The item list is empty or too long.');
  return value.map(item => Object.fromEntries(fields.map(f => [f, String(item?.[f] ?? '').slice(0, 100)])));
};
const image = (value: unknown) => {
  const match = typeof value === 'string' ? /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value) : null;
  if (!match) throw new BadRequest('The photo could not be read.');
  return { inlineData: { mimeType: match[1], data: match[2] } };
};
const json = (responseSchema: unknown) => ({ responseMimeType: 'application/json', responseSchema });

interface Call {
  model: string;
  request: Record<string, unknown>;
  read: (reply: any) => Record<string, unknown>;
}

const replyText = (reply: any): string =>
  (reply?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('').trim();
const user = (...parts: unknown[]) => [{ role: 'user', parts }];

function buildCall(action: unknown, input: Record<string, unknown>): Call {
  switch (action) {
    case 'scan':
      return {
        model: AI_RUNTIME_PROFILE.scanAnalysis.model,
        request: { contents: user(image(input.image), { text: buildScanAnalysisPrompt() }), generationConfig: json(array(ITEM_SCHEMA)) },
        read: r => ({ items: JSON.parse(replyText(r) || '[]') }),
      };
    case 'tag':
      return {
        model: AI_RUNTIME_PROFILE.qrExtraction.model,
        request: { contents: user(image(input.image), { text: buildQrExtractionPrompt() }), generationConfig: json(ITEM_SCHEMA) },
        read: r => ({ item: JSON.parse(replyText(r) || 'null') }),
      };
    case 'outfits':
      return {
        model: AI_RUNTIME_PROFILE.outfitGeneration.model,
        request: {
          contents: user({
            text: buildOutfitGenerationPrompt({
              persona: oneOf(input.persona, PERSONAS, 'Style'),
              agentMode: oneOf(input.agentMode, Object.keys(AGENT_MODE_CONFIG) as AgentMode[], 'Approach'),
              occasion: text(input.occasion, 'Occasion'),
              weather: input.weather ? text(input.weather, 'Weather') : undefined,
              itemManifest: manifest(input.items, ['id', 'desc', 'family']) as Array<{ id: string; desc: string; family: string }>,
            }),
          }),
          generationConfig: json(array(OUTFIT_SCHEMA)),
        },
        read: r => ({ outfits: JSON.parse(replyText(r) || '[]') }),
      };
    case 'chat': {
      if (!Array.isArray(input.messages) || input.messages.length === 0) throw new BadRequest('Write a message first.');
      const contents = input.messages.slice(-20).map((m: { role?: unknown; text?: unknown }) => ({
        role: oneOf(m?.role, ['user', 'model'] as const, 'Message'),
        parts: [{ text: text(m?.text, 'Message', 4000) }],
      }));
      // Gemini expects a conversation to open with the user.
      while (contents.length > 0 && contents[0].role !== 'user') contents.shift();
      if (contents.length === 0) throw new BadRequest('Write a message first.');
      return {
        model: AI_RUNTIME_PROFILE.stylistChat.model,
        request: {
          systemInstruction: {
            parts: [{
              text: buildStylingChatSystemInstruction(
                manifest(input.items, ['desc']).map(i => i.desc),
                oneOf(input.persona, PERSONAS, 'Style'),
                oneOf(input.agentMode, Object.keys(AGENT_MODE_CONFIG) as AgentMode[], 'Approach'),
              ),
            }],
          },
          contents,
        },
        read: r => ({ text: replyText(r) }),
      };
    }
    case 'gaps':
      return {
        model: AI_RUNTIME_PROFILE.wardrobeGaps.model,
        request: {
          contents: user({
            text: buildWardrobeGapPrompt(manifest(input.items, ['category', 'type', 'color', 'family']) as Parameters<typeof buildWardrobeGapPrompt>[0]),
          }),
          generationConfig: json(array(GAP_SCHEMA)),
        },
        read: r => ({ gaps: JSON.parse(replyText(r) || '[]') }),
      };
    case 'shop':
      return {
        model: AI_RUNTIME_PROFILE.shoppingSearch.model,
        request: {
          contents: user({ text: buildShoppingPrompt(text(input.color, 'Color'), text(input.itemType, 'Item')) }),
          tools: [{ googleSearch: {} }],
        },
        read: r => ({
          text: replyText(r),
          sources: (r?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [])
            .map((chunk: { web?: { uri?: string; title?: string } }) => chunk.web)
            .filter((web?: { uri?: string }) => web?.uri?.startsWith('https://')),
        }),
      };
    case 'icon':
      return {
        model: AI_RUNTIME_PROFILE.brandIcon.model,
        request: {
          contents: user({ text: buildBrandIconPrompt(text(input.vibe, 'Look'), text(input.colors, 'Colors')) }),
          generationConfig: { imageConfig: { aspectRatio: '1:1' } },
        },
        read: r => {
          const data = r?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
          if (!data) throw new Error('no image');
          return { image: `data:${data.mimeType ?? 'image/png'};base64,${data.data}` };
        },
      };
    default:
      throw new BadRequest('Unknown request.');
  }
}

// Held in memory, so each server instance counts separately. It slows down abuse
// of a public deployment but is not a hard cap: set a quota on the key as well.
const recentCalls = new Map<string, number[]>();

function isRateLimited(ip: string, now: number): boolean {
  const calls = (recentCalls.get(ip) ?? []).filter(t => now - t < RATE_WINDOW_MS);
  if (calls.length >= RATE_LIMIT) return true;
  recentCalls.set(ip, [...calls, now]);
  if (recentCalls.size > 1000) recentCalls.delete(recentCalls.keys().next().value!);
  return false;
}

export const resetRateLimit = (): void => recentCalls.clear();

function isSameOrigin(origin?: string, host?: string): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function handleAi(
  req: AiRequest,
  env: Record<string, string | undefined>,
  fetchFn: typeof fetch = fetch,
): Promise<AiReply> {
  const apiKey = env.GEMINI_API_KEY;
  if (req.method === 'GET') return { status: 200, body: { available: Boolean(apiKey) } };
  if (req.method !== 'POST') return { status: 405, body: { error: 'Method not allowed.' } };
  if (!isSameOrigin(req.origin, req.host)) return { status: 403, body: { error: 'Requests must come from the app.' } };
  if (!apiKey) return { status: 503, body: { error: 'AI features are not set up.' } };

  let call: Call;
  try {
    const input = (req.body ?? {}) as Record<string, unknown>;
    if (JSON.stringify(input).length > MAX_BODY) throw new BadRequest('The photo is too large.');
    call = buildCall(input.action, input);
  } catch (error) {
    if (error instanceof BadRequest) return { status: 400, body: { error: error.message } };
    throw error;
  }
  if (isRateLimited(req.ip, Date.now())) {
    return { status: 429, body: { error: 'Too many requests. Try again in a few minutes.' } };
  }

  try {
    const response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${call.model}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(call.request),
        signal: AbortSignal.timeout(50_000),
      },
    );
    if (!response.ok) {
      console.error(`Gemini answered ${response.status}`);
      return { status: 502, body: { error: 'The AI service is unavailable right now.' } };
    }
    return { status: 200, body: call.read(await response.json()) };
  } catch (error) {
    console.error('Gemini request failed:', error instanceof Error ? error.name : 'unknown error');
    return { status: 502, body: { error: 'The AI service is unavailable right now.' } };
  }
}
