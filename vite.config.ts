import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "petaldeck-startup-retry",
      apply: "serve",
      configureServer(server) {
        // A missed file event can leave old export lists in Vite's memory.
        // A browser refresh alone would serve the same stale modules again.
        server.ws.on("petal:startup-failed", () => {
          server.environments.client.moduleGraph.invalidateAll();
        });
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  clearScreen: false,
  // Prebundle the editor subpaths on the first dev load. Discovering them
  // after the app has mounted forces an extra reload during startup.
  optimizeDeps: {
    include: ["@tiptap/pm/history", "@tiptap/pm/tables"],
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || "127.0.0.1",
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
