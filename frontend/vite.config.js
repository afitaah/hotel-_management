import {defineConfig} from 'vite';
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Docker Compose publishes the app on :8088 (web→api). Local `go run` on :8080
    // is optional; when its DB is down, login returns generic "Operation failed."
    proxy: {'/api': 'http://127.0.0.1:8088'},
  },
});
