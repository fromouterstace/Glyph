import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Kept separate from the serving config: unit tests need no ports or secrets.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    // Keep JSDOM workers bounded when release and dedicated gates share a sandbox.
    maxWorkers: 1,
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'https://glyph.example' } },
    include: ['tests/**/*.test.tsx'],
  },
});
