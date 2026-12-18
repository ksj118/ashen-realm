import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // 로컬·단일 서버 배포는 상대 경로('./'), GitHub Pages 하위 경로 배포는 VITE_BASE=/ashen-realm/
  const env = loadEnv(mode, '.', 'VITE_');
  return {
    base: env.VITE_BASE || './',
    server: {
      host: '127.0.0.1',
      port: 5173,
      fs: { allow: ['..', '../..', '../../packages'] },
      proxy: { '/api': 'http://127.0.0.1:8787' },
    },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
    build: { target: 'es2020', assetsInlineLimit: 0 },
    optimizeDeps: { exclude: ['@ashen/core'] },
  };
});
