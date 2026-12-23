import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { testTimeout: 30_000, hookTimeout: 30_000, env: { PGLITE_DIR: "memory://", DATABASE_URL: "" }, include: ["tests/**/*.test.ts"] },
});
