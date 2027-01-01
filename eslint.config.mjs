import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "apps/web/out/**", "**/next-env.d.ts", "**/.next/**", "**/.turbo/**", "**/coverage/**"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.mjs"],
    languageOptions: {
      globals: { URL: "readonly", process: "readonly", console: "readonly" }
    }
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": "error",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)ee(/|$)",
              message: "Do not import code from enterprise-licensed ee/ folders."
            }
          ]
        }
      ],
      eqeqeq: ["error", "always"],
      "no-debugger": "error"
    }
  }
);
