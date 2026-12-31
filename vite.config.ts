import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Builds the page into build/dist/page, and runs the tests.
export default defineConfig(({ mode }) => ({
  root: mode === "test" ? "." : "page",
  plugins: [react()],
  build: { outDir: "../build/dist/page", emptyOutDir: true },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "server",
          environment: "node",
          include: ["{server,shared,test}/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "ui",
          environment: "jsdom",
          include: ["{ui,page}/**/*.test.{ts,tsx}"],
          setupFiles: ["ui/test-setup.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["server/**/*.ts", "{ui,page}/**/*.{ts,tsx}", "shared/**/*.ts"],
      exclude: [
        "**/*.test.*",
        "ui/test-setup.ts",
        "server/testing/**",
        "ui/testing/**",
        "page/main.tsx",
      ],
      reportsDirectory: "build/coverage",
      reporter: ["text", "lcov", "json"],
    },
  },
}));
