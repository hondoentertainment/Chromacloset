import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleAi } from './server/ai';

// Serves /api/ai under `npm run dev`, as Vercel does in production.
function aiApi(env: Record<string, string>): Plugin {
  return {
    name: 'ai-api',
    configureServer(server) {
      server.middlewares.use('/api/ai', (req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', async () => {
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString());
          } catch {
            body = undefined;
          }
          const reply = await handleAi(
            { method: req.method ?? 'GET', origin: req.headers.origin, host: req.headers.host, ip: 'local', body },
            env,
          );
          res.statusCode = reply.status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(reply.body));
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  server: { port: 3000 },
  // Never put a key in `define`: it would be written into the public bundle.
  plugins: [react(), tailwindcss(), aiApi(loadEnv(mode, process.cwd(), ''))],
  resolve: { alias: { '@': path.resolve(__dirname, '.') } },
}));
