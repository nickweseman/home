import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    assetsDir: "_assets",
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8788",
      "/mcp": "http://127.0.0.1:8788",
      "/oauth": "http://127.0.0.1:8788",
      "/.well-known": "http://127.0.0.1:8788",
    },
  },
});
