import { precompile } from "@ark/aot/unplugin";
import { defineConfig } from "vitest/config";

// Precompile arktype in tests as `ark emit` does in the build, so arktype3aot.ts is tested precompiled.
export default defineConfig({
  plugins: [precompile.vite()],
});
