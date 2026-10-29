import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Tests share one database and truncate between tests.
    fileParallelism: false,
    testTimeout: 20000,
  },
});
