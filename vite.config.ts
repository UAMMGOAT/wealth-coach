import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { coachApi } from './server/vite-plugin.ts';

// LLM_* 只给服务端用：不带 VITE_ 前缀，Vite 不会把它们打进前端代码
export default defineConfig(({ mode }) => ({
  plugins: [coachApi(loadEnv(mode, process.cwd(), 'LLM_'))],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
}));
