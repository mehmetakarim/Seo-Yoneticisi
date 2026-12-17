import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import type { Plugin } from "vite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Baklava ikonlarını (SVG) uygulamayla birlikte sunar; bl-icon bunları çalışma anında adından çeker.
function baklavaIcons(): Plugin {
  const dir = join(process.cwd(), "node_modules/@trendyol/baklava-icons/icons");
  return {
    name: "baklava-icons",
    configureServer(server) {
      server.middlewares.use("/baklava-icons", (req, res, next) => {
        const name = (req.url ?? "").split("?")[0].replace(/^\//, "");
        if (!/^[a-z0-9_-]+\.svg$/.test(name)) return next();
        try {
          res.setHeader("Content-Type", "image/svg+xml");
          res.end(readFileSync(join(dir, name)));
        } catch {
          next();
        }
      });
    },
    generateBundle() {
      for (const name of readdirSync(dir)) {
        if (name.endsWith(".svg")) {
          this.emitFile({ type: "asset", fileName: `baklava-icons/${name}`, source: readFileSync(join(dir, name)) });
        }
      }
    },
  };
}

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [
    vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith("bl-") } } }),
    baklavaIcons(),
  ],
  // Prebundle the lazy auth client before the login form sends its first request.
  optimizeDeps: { include: ["@supabase/supabase-js"] },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
