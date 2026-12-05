import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import packageJson from "./package.json" with { type: "json" };

const { version } = packageJson;

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  base: "./",
  // Tauri の開発モードはこのポートを見に行く（src-tauri/tauri.conf.json の devUrl）
  server: { port: 1420, strictPort: true },
  clearScreen: false,
});
