import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function devCorsProxyPlugin(): Plugin {
  const allowedHosts = new Set([
    'www.youtube.com',
    'youtube.com',
    'raw.githubusercontent.com',
  ]);

  return {
    name: 'kuritube-dev-cors-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__proxy', async (req, res) => {
        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const target = reqUrl.searchParams.get('url');
          if (!target) {
            res.statusCode = 400;
            res.end('Missing url param');
            return;
          }
          const parsed = new URL(target);
          if (parsed.protocol !== 'https:' || !allowedHosts.has(parsed.hostname)) {
            res.statusCode = 403;
            res.end('Forbidden host');
            return;
          }
          const upstream = await fetch(parsed.toString(), {
            headers: {
              'Cache-Control': 'no-cache',
              'Accept-Language': 'vi,en;q=0.9',
              'User-Agent': 'Mozilla/5.0 (Linux; Android 13) KuriTube/1.0',
            },
          });
          res.statusCode = upstream.status;
          const contentType = upstream.headers.get('content-type');
          if (contentType) {
            res.setHeader('Content-Type', contentType);
          }
          const body = await upstream.text();
          res.end(body);
        } catch (err) {
          res.statusCode = 502;
          res.end(String(err));
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), devCorsProxyPlugin()],
  server: {
    host: true,
    port: 5174,
    watch: {
      ignored: ['**/android/**', '**/dist/**', '**/scripts/**'],
    },
  },
});
