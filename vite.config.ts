import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const localRateProxy = {
  name: 'local-bna-rate-proxy',
  configureServer(server: import('vite').ViteDevServer) {
    server.middlewares.use('/.netlify/functions/bna-rate', async (_request, response, next) => {
      try {
        const fetchBna = (globalThis as unknown as { fetch: (url: string) => Promise<{ ok: boolean; text: () => Promise<string> }> }).fetch;
        const upstream = await fetchBna('https://www.bna.com.ar/Personas');
        if (!upstream.ok) throw new Error('No se pudo consultar el Banco Nación.');
        const html = await upstream.text();
        const start = html.indexOf('id="divisas"');
        const section = html.slice(start, start + 12000);
        const dateText = section.match(/class="fechaCot"[^>]*>([^<]+)</i)?.[1]?.trim();
        const date = dateText?.split('/').reverse().join('-');
        const row = section.match(/<td[^>]*class="tit"[^>]*>\s*Dolar U\.S\.A\s*<\/td>\s*<td[^>]*>\s*([0-9.,]+)\s*<\/td>\s*<td[^>]*>\s*([0-9.,]+)\s*<\/td>/i);
        const rate = row?.[2] ? Number(row[2].includes(',') ? row[2].replace(/\./g, '').replace(',', '.') : row[2]) : 0;
        if (!date || rate <= 0) throw new Error('No encontramos la cotización del dólar vendedor.');
        response.setHeader('content-type', 'application/json; charset=utf-8');
        response.end(JSON.stringify({ arsPerUsd: rate, date, source: 'Banco de la Nación Argentina · Divisas · vendedor' }));
      } catch (error) {
        response.statusCode = 502;
        response.setHeader('content-type', 'application/json; charset=utf-8');
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Error al consultar la cotización.' }));
      }
    });
  },
};

export default defineConfig(({ mode }) => ({
  base: loadEnv(mode, '.', '').GITHUB_PAGES === 'true' ? '/mesa-chica/' : '/',
  plugins: [react(), localRateProxy],
}));
