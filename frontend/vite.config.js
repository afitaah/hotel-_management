import {defineConfig} from 'vite';
export default defineConfig({
  optimizeDeps: { include: ['fflate', 'jspdf', 'jspdf-autotable'] },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // The native launcher selects Go directly. Keep Compose as the default.
    proxy: {'^/(so/)?api/': process.env.HMS_API_TARGET || 'http://127.0.0.1:8088'},
  },
});
