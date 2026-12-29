import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAi } from '../server/ai.js';

export const config = { maxDuration: 60 };

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse): Promise<void> {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  const reply = await handleAi(
    {
      method: req.method ?? 'GET',
      origin: req.headers.origin,
      host: req.headers.host,
      ip: forwarded || req.socket.remoteAddress || 'unknown',
      body: req.body,
    },
    process.env,
  );
  res.statusCode = reply.status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(reply.body));
}
