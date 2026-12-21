//  @ts-check

import { tanstackConfig } from "@tanstack/eslint-config"

export default [
  ...tanstackConfig,
  {
    rules: {
      "import/no-cycle": "off",
      "import/order": "off",
      "import/consistent-type-specifier-style": "off",
      "sort-imports": "off",
      "@typescript-eslint/array-type": "off",
      "@typescript-eslint/require-await": "off",
      "pnpm/json-enforce-catalog": "off",
    },
  },
  {
    // Scoped relaxation for the PORTED LEGACY layer (step 2 client port).
    //
    // The ERP components/pages/hooks copied from the legacy Next.js app
    // were written against looser types (drizzle-zod 0.5 optional fields,
    // React 18 types, `any`-heavy APIs) and are full of defensive `?.`,
    // null checks, casts and @ts-ignore that today's type-aware rules
    // flag as "unnecessary". Step 3 rebuilds this UI layer from scratch,
    // so rewriting ~200 faithfully-ported spots now would only diverge
    // from the legacy sources the later port steps diff against. The
    // rules stay on for everything NEW (routes/, lib/, server/, the
    // hooks outside api/, styles).
    files: [
      "src/components/**",
      "src/page-components/**",
      "src/hooks/api/**",
      "src/types/**",
      "src/utils/**",
    ],
    rules: {
      "@typescript-eslint/no-unnecessary-condition": "off",
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
      "@typescript-eslint/ban-ts-comment": "off",
      "@typescript-eslint/naming-convention": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-non-null-asserted-optional-chain": "off",
      "@typescript-eslint/prefer-for-of": "off",
      "no-constant-condition": "off",
      "no-useless-escape": "off",
      "no-shadow": "off",
      "@stylistic/spaced-comment": "off",
      "import/no-duplicates": "off",
    },
  },
  {
    ignores: ["eslint.config.js", ".prettierrc"],
  },
]
