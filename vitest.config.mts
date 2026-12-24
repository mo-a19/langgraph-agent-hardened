import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": `${import.meta.dirname}/src` } },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: "./tests/database.ts",
    env: { APP_PASSWORD: "only-for-the-tests" },
  },
});
