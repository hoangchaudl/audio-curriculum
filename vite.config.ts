import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

// Local emulator preview only: /api/spock with a fictional feed. Never reads the real calendar.
const spockDemo = () => ({
  name: 'spock-demo',
  apply: 'serve' as const,
  async configureServer(server: import('vite').ViteDevServer) {
    if (process.env.VITE_FIREBASE_EMULATORS !== 'true') return;
    const {createHandler} = await import('./api/spock.js');
    const {demoCalendar} = await import('./scripts/spock-demo.mjs' as string);
    server.middlewares.use('/api/spock', createHandler({
      feedUrl: 'https://calendar.invalid/demo',
      firestore: `http://127.0.0.1:${process.env.VITE_FIRESTORE_PORT || 8080}/v1/projects/demo-audio-curriculum/databases/(default)/documents`,
      fetchFeed: async () => new Response(demoCalendar()),
    }));
  },
});

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), spockDemo()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        // Two pages: the Training Program (/) and the Audio Hub (/audiohub/).
        // Separate entries, so neither downloads the other's code.
        input: {
          main: path.resolve(__dirname, 'index.html'),
          audiohub: path.resolve(__dirname, 'audiohub/index.html'),
        },
        output: {
          // Big libraries in their own files: they change rarely, so browsers
          // keep them cached across deploys.
          manualChunks: {
            react: ['react', 'react-dom'],
            firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
            // (react-markdown is loaded lazily - see Md in assessment/ui.tsx.)
          },
        },
      },
    },
    server: {
      // Port 3000 by default; PORT env lets tooling assign a free port.
      port: process.env.PORT ? Number(process.env.PORT) : 3000,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
