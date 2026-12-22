// The dev harness imports the package's Tailwind 4 theme entry point
// (`@bluevoid/ui/theme.css`) for its component styling. This package has no
// vite/client types reference of its own, so the ambient CSS-module
// declaration keeps the side-effect import typecheckable.
declare module "*.css"