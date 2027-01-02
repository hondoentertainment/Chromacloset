# Chromacloset

Keep a list of your clothes by color and get outfits from what you already own.

Your closet is saved in your browser (localStorage). There is no account and no database, so it stays on one device.

## What it does

- **Add clothes** by hand or from a photo. The main color is read from the photo in the browser and given an everyday name such as Navy or Olive
- **Colors**: browse your closet by color
- **Outfits**: pick a style, an occasion and the weather. Looks are built from color and category rules, and get better as you rate them
- **Trip**: say how long, what weather and whether there is a dressy evening, and get a small set of clothes that gives a different look each day, with a list to tick while you pack
- **Home**: totals, how evenly your colors and categories are spread, possible duplicates, a week of saved looks, and what to buy next
- **Sample closet** to try it without adding anything

### With a Gemini key

These need `GEMINI_API_KEY` on the server, and stay hidden without it: finding every item in one closet photo, reading product tags, AI-written outfits and gaps, the stylist chat, shopping search, and the closet icon. Photos and item names you use with them are sent to Google.

## Run it

Needs Node.js 22.

```bash
npm install
npm run dev          # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests, including the AI endpoint |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build in `dist/` |
| `npm run check:build` | Checks that the build contains the app and no key |

GitHub Actions runs all four on every pull request.

## Deploy to Vercel

Import the repository; `vercel.json` has the settings. Add `GEMINI_API_KEY` to turn on the AI features, which `api/ai.ts` serves.

The endpoint only answers the app itself and limits each visitor to 30 requests in 10 minutes per server instance. Set a quota on the key as well if the site is public. Never use a `VITE_` name for the key: Vite copies those into the public JavaScript. **If you set `VITE_GEMINI_API_KEY` on an earlier deployment, replace that key.**

Optional: `VITE_ANALYTICS_REMOTE_ENABLED=true` with `VITE_ANALYTICS_REMOTE_ENDPOINT` sends usage events to your own endpoint. Otherwise they stay in the browser. `VITE_ENABLE_INTERNAL_TOOLS=true` shows the debug tab.

## Code

- `components/`: screens. `contexts/ClosetContext.tsx` holds the closet
- `services/`: logic with no UI (colors, outfits, preferences, storage)
- `server/ai.ts`: every Gemini call. `services/aiConfig.ts` has the models and prompts
- `docs/`: release and smoke checklists. `docs/planning/` has earlier product plans
