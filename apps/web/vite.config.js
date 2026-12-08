import { precompile } from "@ark/aot/unplugin";
import { devtools } from "@tanstack/devtools-vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { comlink } from "vite-plugin-comlink";

// https://vitejs.dev/config/
export default defineConfig({
  // precompile goes after the router plugin and before plugins that rewrite modules, as @ark/aot requires.
  plugins: [devtools(), TanStackRouterVite(), precompile.vite(), comlink(), react()],
  worker: {
    // The benchmarks run in this worker, so it precompiles arktype too. Vite builds workers
    // with Rollup, where precompile.vite() never finishes loading the worker; use the Rollup plugin.
    plugins: () => [precompile.rollup(), comlink()],
  },
});
