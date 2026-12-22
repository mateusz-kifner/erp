// @bluevoid/test-pages — dev-only component test pages (TODO step 3): one
// page per component exported by @bluevoid/ui, following the
// charger-configurator `/test` pattern. Consumed by apps/web's dev-only
// /test routes; the package never reaches a production bundle (the routes
// gate their import behind `import.meta.env.DEV`, which the production
// build statically folds to false and tree-shakes away).
//
// The harness styles the demos with the package's own Tailwind 4 theme
// (the reference variables + the SimpleTooltip `.tooltip` rules). The import
// rides the lazy chunk the /test routes load, so it is dev-only by
// construction — the app's own stylesheet is untouched in production.
import "@bluevoid/ui/theme.css"

export { testPages, getTestPage, type TestPageMeta } from "./registry"
export { TestPagesIndex } from "./index-page"
export { TestComponentPage } from "./component-page"