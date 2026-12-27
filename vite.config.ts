/// <reference types="vitest/config" />
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createRoutes } from './server/routes';
import { configFromEnv } from './server/config';

// Serves the same /api routes as the Vercel functions during `vite dev` / `vite preview`,
// so secrets (Gemini, Google, Supabase service role) only ever live server-side.
const apiPlugin = (env: Record<string, string>): Plugin => {
  const routes = createRoutes(configFromEnv({ ...process.env, ...env }));
  const mount = (middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void }) =>
    middlewares.use((req, res, next) => {
      const handler = routes[(req.url ?? '').split('?')[0]];
      if (handler) void handler(req, res);
      else next();
    });
  return {
    name: 'api-routes',
    configureServer(server) { mount(server.middlewares); },
    configurePreviewServer(server) { mount(server.middlewares); },
  };
};

// Files the PDF reader fetches only when a document needs them: fonts of older Chinese, Japanese and
// Korean PDFs, and decoders for scanned pictures. Taken from the package, so they always match its version.
const pdfAssets = (): Plugin => {
  const root = path.resolve(__dirname, 'node_modules/pdfjs-dist');
  const files = ['cmaps', 'wasm'].flatMap(dir => fs.readdirSync(path.join(root, dir)).filter(f => !f.startsWith('quickjs')).map(f => `${dir}/${f}`));
  return {
    name: 'pdf-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files.find(f => req.url?.split('?')[0] === `/pdfjs/${f}`);
        if (!file) return next();
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
        if (file.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript');
        res.end(fs.readFileSync(path.join(root, file)));
      });
    },
    generateBundle() { for (const f of files) this.emitFile({ type: 'asset', fileName: `pdfjs/${f}`, source: fs.readFileSync(path.join(root, f)) }); },
  };
};

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    // Whether the server can renew Google sign-ins; the secret itself never reaches the browser.
    const has = (name: string) => !!(process.env[name] ?? env[name]);
    const keepSignedIn = has('GOOGLE_CLIENT_SECRET');
    // Without an email service, the report form points to GitHub.
    const feedbackForm = has('RESEND_API_KEY') && has('FEEDBACK_EMAIL');
    return {
      define: { 'import.meta.env.KEEP_SIGNED_IN': JSON.stringify(keepSignedIn), 'import.meta.env.FEEDBACK_FORM': JSON.stringify(feedbackForm) },
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react(), pdfAssets(), apiPlugin(env)],
      // React rarely changes; on its own it stays cached across deployments.
      build: {
        // Font pieces stay separate files, so a browser downloads only the characters it shows.
        assetsInlineLimit: file => (file.endsWith('.woff2') ? false : undefined),
        rollupOptions: { input: ['index.html', 'privacy/index.html', 'terms/index.html'], output: { manualChunks: { react: ['react', 'react-dom', 'react-dom/client'] } } },
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      test: {
        environment: 'node',
        include: ['tests/**/*.test.ts', 'lib/**/*.test.ts'],
      },
    };
});
