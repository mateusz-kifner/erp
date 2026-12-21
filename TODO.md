# TODO — BlueVoid ERP Modernization

Modernization roadmap for this legacy project. Three sequential steps.

> **Workflow rule:** always commit and push changes to the `new_2026` branch.

## Step 1 — Update all libraries & migrate to newest versions

> ⚠️ The current build is **not stable** — the upgrade will likely surface errors.
> **Fix every error encountered** along the way; the project must end this step building and running cleanly.

- [ ] Upgrade tooling: pnpm (8 → latest), Node (>= 20 → current LTS), TypeScript 5.5 → latest
- [ ] Next.js 14 → 15 (fix breaking changes; router migration happens in Step 2)
- [ ] React 18 → 19 + matching `@types/react`
- [ ] tRPC `11.0.0-rc.477` → stable tRPC v11
- [ ] Auth: next-auth v4 → Auth.js (next-auth v5) with Drizzle adapter
- [ ] Drizzle ORM + drizzle-kit → latest (review schema/migration API changes)
- [ ] Tailwind CSS 3 → 4 (CSS-based config, drop `tailwindcss-animate`, update PostCSS)
- [ ] TanStack Query / React Table / Form → latest
- [ ] Biome 1.8 → latest
- [ ] Bump all remaining dependencies (`@radix-ui/*`, tiptap, sonner, vaul, zod, etc.) to latest
- [ ] Fix all resulting build/type/lint/test errors until `build`, `typecheck`, `lint`, `test` pass

## Step 2 — Migrate to TanStack Start

> Not T3 Stack. TanStack Start is a new router-based project — **most pages will need to be rewritten**.

- [ ] Scaffold a new project with the official TanStack CLI: `npx @tanstack/cli create` (TanStack Start)
- [ ] Rewrite most pages into the new TanStack Start router structure
- [ ] **Keep the features architecture** and the **server architecture** — files may be mixed, moved, or changed; what matters is that a features-based architecture exists and is logically and soundly made
- [ ] More sweeping changes to the **UI** are allowed (component functionality rules from Step 3 still apply)
- [ ] Port server logic (tRPC routers, Drizzle schema, auth) into the new architecture
- [ ] Re-apply Step 1 work on top of the new scaffold
- [ ] Final end-to-end verification: dev, build, tests, production deploy

## Step 3 — Rebuild shadcn/ui components

- [ ] Create a **new temp project** and install shadcn CLI, then install **all base UI components** from the shadcn library as a reference base
- [ ] Reference for the modern shadcn/theming setup: [`charger-configurator`](/home/tyfon/Programming/OLD/React/charger-configurator) (new-york style, Tailwind 4 CSS variables, lucide icons)
- [ ] **Do NOT blindly overwrite** existing components — most differ from the shadcn base
- [ ] Overwrite a component with its shadcn version **only if functionality is preserved**
- [ ] The only acceptance criterion is **functionality** — the look may change after migration
- [ ] Add **tests for the components**
- [ ] Ensure a **test page exists for every single component**; newer shadcn components have no corresponding test page yet — add those as well