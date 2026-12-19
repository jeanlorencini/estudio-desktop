import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: "127.0.0.1" },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    // A interface do Desktop e o app do celular (docs/CELULAR.md), servido pelo hub.
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        celular: resolve(import.meta.dirname, "celular/index.html"),
      },
    },
  },
});
