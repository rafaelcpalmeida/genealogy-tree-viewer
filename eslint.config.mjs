import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // Build artifacts, test output and the 100x run's scratch folder; flat
  // config does not read .gitignore.
  { ignores: ["dist/", "playwright-report/", "test-results/", ".100x/"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
);