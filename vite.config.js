import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages: https://emplant2000.github.io/wakemoog/
  // Vercel はプロジェクト環境変数で VITE_BASE=/ を設定
  base: process.env.VITE_BASE ?? "/wakemoog/",
});
