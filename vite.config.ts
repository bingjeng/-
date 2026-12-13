import { defineConfig } from 'vite';

// 飞书仪表盘插件由宿主按相对路径加载，必须 base: './'。
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    cssCodeSplit: false,
    chunkSizeWarningLimit: 2048,
  },
});
