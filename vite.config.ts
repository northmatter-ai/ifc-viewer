import { defineConfig } from "vite";

export default defineConfig({
  // Relative base: the same build works at a domain root, in a sub-path
  // (GitHub Pages project sites) or from any static host without changes.
  base: "./",
  worker: { format: "es" },
  // Pre-bundle in dev so the IFC worker's first import doesn't trigger a
  // dependency re-optimisation (and a page reload) mid-load.
  optimizeDeps: {
    include: ["@thatopen/components", "@thatopen/components-front", "@thatopen/fragments", "three", "web-ifc"],
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 4000,
  },
  server: { host: true },
  preview: { host: true },
});
