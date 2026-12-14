import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "json-summary"],
      thresholds: {
        statements: 98.01,
        branches: 98.01,
        functions: 98.01,
        lines: 98.01,
      },
    },
  },
});
