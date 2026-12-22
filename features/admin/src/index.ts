// @bluevoid/admin — admin-only operations.
//
// Stage F: the legacy admin router (src/server/api/admin/router.ts) lands
// here — `purgeAuthTokens`, the DEMO-mode workaround the sign-in page's
// demo branch calls (the fixed "testuser" magic-link token collides when
// two demo sign-ins overlap; purging the verification table clears it).
// The package was a placeholder skeleton until this stage.
export { adminRouter } from "./router";
