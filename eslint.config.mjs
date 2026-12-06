import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // Build artifacts and test output; flat config does not read .gitignore.
  { ignores: ["dist/", "playwright-report/", "test-results/"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
);