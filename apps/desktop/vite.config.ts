import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("/katex/")) return "vendor-katex";
          if (id.includes("/highlight.js/")) return "vendor-hljs";
          if (id.includes("/marked/")) return "vendor-marked";
          if (id.includes("/@tauri-apps/")) return "vendor-tauri";
          if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/scheduler/")) {
            return "vendor-react";
          }
        }
      }
    }
  }
});
