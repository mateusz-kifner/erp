
# TODO — BlueVoid ERP (next phase)

> The big-bang modernization TODO is complete — archived in `TODO.migration.md`. This file tracks operator-reported error fixing plus the open modernization items migrated to the bottom.

# error fixing
-[x] there is really annoying problem with left panel, icon that changes size with arrow. (from devtools:```<button type="button" class="inline-flex items-center justify-center gap-2 text-sm font-medium whitespace-nowrap ring-offset-background transition-colors focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 border border-input h-10 w-10 rounded-full border-none bg-black/40 hover:bg-black/60 hover:text-stone-50" data-tsd-source="/src/components/layout/Navigation/Navigation.tsx:197:15"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="tabler-icon tabler-icon-arrow-right stroke-gray-200" data-tsd-source="/src/components/layout/Navigation/Navigation.tsx:217:19"><path d="M5 12l14 0"></path><path d="M13 18l6 -6"></path><path d="M13 6l6 6"></path></svg></button>``` ) sometimes disappears when button is clicked.
-[x] chat page -> new chat cannot select any user to chat with. why is that ?
-[x] demo page can login for only one user add more variety, at least one per user role. (except admin, but allow login as admin if env DEMO_ADMIN="<email>" is set. You are supposed to make admin account with this email)

## Migrated from the modernization TODO (open items)

- [x] 6.13 Operator-requested (added 2026-12-25): revise and improve the color picker in the application — it is lacking compared to previous versions of the app
- [x] 6.14 Operator-requested (added 2026-12-25): SVG editor viewport revision (staged — see sub-items)
  - [x] 6.14a Viewport must take ALL available width/height with the canvas rendered inside; canvas background color option + checkerboard option for transparency
  - [x] 6.14b Rotation gizmo does not rotate with the object — fix; plus a way to reset rotation (6.14 item 3)
  - [x] 6.14c Group right-sidebar properties — only options applicable to the current selection, canvas settings when nothing is selected (6.14 item 4)
  - [x] 6.14d Context menu for selected components reproducing most Inkscape context-menu settings (6.14 item 2)
  - [x] 6.14e Hue slider in the color picker not working (check whether 6.13 fixed it) (6.14 item 5)
  - [x] 6.14f A way to set gradient and image as background (6.14 item 6)
-[x] steal favicon and logo from /home/tyfon/Programming/Web/blog-tanstack/public/

# Papercut bug hunt (operator-requested 2026-12-25)

> The user said there is a papercut bug on a page but no more info was provided. Each subtask analyzes ONE page (or tight page group) of the running apps/web app with that limited information, attempts to find a bug, verifies the candidate bug is real and not expected behavior, then fixes it. Mark [x] when the hunt is done and any confirmed papercut is fixed; append "(clean)" when a thorough hunt found no real bug. Commit and push every fix.

- [x] PC1 Layout components: Navigation, sidebar, header, app shell, theme controls (fixed: theme toggle now persists — mantine useLocalStorage function-updater path was storage-writing inside the setState updater and canceling itself under dev StrictMode; svg-editor nav brand row resolved by route segment instead of the mismatched `svgEditor` key, both trees for the theme fix)
- [x] PC2 Landing/root page (routes/index.tsx) (fixed: root ran no theme-init and sits outside the /auth + /erp themed shells, so it painted the light `:root` palette for every visitor — a dark-theme user landing here via the sign-in callback (`callbackURL=/`) got a white page while /auth and /erp rendered dark; added the sibling shells' `user-theme` init effect. Out of scope, recorded not built: the "Project ready!" scaffold copy and the absent enter-ERP link are an unbuilt landing page (missing feature); 404/ErrorPage shares the missing theme-init)
- [x] PC3 Sign-in page (auth/signin) (fixed: a failed magic-link verify appended `?error=` to callbackURL (`/`) — a landing page that renders no `?error=` state — so invalid/expired/consumed tokens dead-ended silently on the scaffold; errors now route back to the sign-in page's `?error=` banner via `errorCallbackURL` on the demo verify URL and the magic-link request; light-theme users got near-black heading text on the hardcoded dark sign-in card — headings now carry an explicit light text color, both trees)
- [x] PC4 Auth utility pages (auth/error, auth/verify-request, auth/signin-redirect) (fixed: light-theme users got near-black text on the hardcoded dark cards of /auth/error and /auth/verify-request — PC3's sign-in defect, headings plus paragraphs; every text node on both cards now carries an explicit light color (the verify host link inherits from its paragraph), both trees; the 30rem verify-request card overflowed a 375px viewport (sides and paragraph lines clipped) — max-w-full added, desktop size unchanged, both trees. Recorded, not built: nothing sends ?callbackUrl=, so the originally requested page is lost through the sign-in round trip (feature); the sign-in page's non-demo card shares the 30rem overflow (PC3's page); the host link's "/" destination and the generic error wording are verbatim legacy; pre-hydration theme flash is PC29's)
- [x] PC5 ERP dashboard (erp/index) (hunted the /erp interstitial and the /erp/task page it redirects to, signed in as employee and manager: hover-expand nav controls, detail view, workspace tabs, nav popover links, invalid id, zero-match search, mobile 375, keyboard focus; fixed: pagination left Next ENABLED with zero pages (a search matching nothing) or a range shrunk below the active page — >= test plus matching mute state, both trees; recorded, not built: TaskView feeds raw relation ids into object-expecting widgets (Pliki tile shows an unnamed file with an /api/files/undefined?download link; Klient/Adres/Produkty/Pracownicy render empty) — verbatim legacy, relation resolution is a feature; the dead refresh button and the commented-out order list sit in the legacy "TODO: Fix This" block; the header gear clips at 375px (shell chrome, the 6.6 judgment measured 390px))
- [x] PC6 Task list (erp/task) (fixed: the list's search filter compared raw strings (`name/notes`.includes(query)), so an uppercase query ("FOLIA") reported zero tasks over data that exists while the app's other search surfaces — global search, order-list filter — all match case-insensitively via SQL ilike; needle now lowercased once, both trees; verified in the running app: FOLIA/NADRUK/KAMPANIA match, lowercase/no-match/empty unchanged, no console errors. Recorded, not built: the `<List>` is the legacy commented-out "TODO: Fix This" block so the page renders no rows and search/sort feedback is only the pagination count (PC5's record); the dead refresh button and sort-icon direction stay as PC5 recorded; session.me (this page's data source) is not invalidated by order mutations elsewhere (OrdersPage's reloadQueries invalidates order+spreadsheet only), so the list can show stale orders until a remount past the 10s staleTime — app-wide cache semantics; the collapsed 5.5rem nav rail clips the portaled 32rem panel, leaving stray sort/pagination controls on the rail — uniform across every NavigationPortal page, nav-clip design; search also matches raw `notes` HTML (`<p>` fragments) and the page has no loading/empty/error UI — inherited)
- [x] PC7 Task detail (erp/task/$id) (hunted the detail view in the running app — both roles, both themes, 375px, keyboard, deep links, invalid ids: fixed the status enum key — TaskView fed EditableEnum "in production" (space) while the dictionary key (pl/en.json), the seed and both order views all use in_production, so the option rendered as raw untranslated English and saving it wrote a status the order page renders as an empty select (measured: 200 write, then blank combobox on /erp/order/3); now in_production, both trees; fixed silent save loss — the update mutation's rejection died in .catch(console.log), so a Notatki edit over the varchar(255) cap (the seed's task-3 note is a recorded 255-char fitVarchar edge case) vanished on reload with no signal; onError now raises the app's standard toast, both trees; fixed the "Lodaing ..." typo in EditableRichText's lazy fallback, both trees. Recorded, not built: mutation errors are swallowed the same way in 10+ other editable views (app-wide pattern, wants a dedicated stage); tiptap re-normalizes the unclosed clamped seed note by adding </p>, so any Notatki edit on task 3 still trips the 255 cap (the toast now makes that visible; schema/seed edge-case is a data-model decision); the app-wide theme init paints class-less for ~500ms and Mantine's useLocalStorage persists the default "0" on the first /erp mount (shell maps missing → dark, context default is light) — PC29's theme item; /erp/task/<non-numeric> renders an empty shell (verbatim legacy getQueryAsIntOrNull semantics); the mobile tab strip stays hidden until the header chevron toggle (intended, verified opening and clickable); the palm-tree FAB is the dev-only TanStack devtools button. Restored order 3's notes to the seed's fitVarchar value (255 chars) after hunt keystrokes silently saved truncated variants through the UI.)
- [ ] PC8 Expense list (erp/expense)
- [ ] PC9 Expense detail (erp/expense/$id)
- [ ] PC10 Customer list (erp/customer)
- [ ] PC11 Customer detail (erp/customer/$id)
- [ ] PC12 Order list (erp/order)
- [ ] PC13 Order detail (erp/order/$id)
- [ ] PC14 Product list (erp/product)
- [ ] PC15 Product detail (erp/product/$id)
- [ ] PC16 Warehouse (erp/warehouse)
- [ ] PC17 Calendar (erp/calendar)
- [ ] PC18 User list (erp/user)
- [ ] PC19 User detail (erp/user/$id)
- [ ] PC20 Chat list (erp/chat)
- [ ] PC21 Chat conversation (erp/chat/$conversationId)
- [ ] PC22 Barcode scanner (erp/barcode/scanner)
- [ ] PC23 Global properties list (erp/global-properties)
- [ ] PC24 Global property detail (erp/global-properties/$id)
- [ ] PC25 Settings core (settings index, colors, email-credentials)
- [ ] PC26 Settings dev pages (settings/editable, settings/shadcn, settings/tests)
- [ ] PC27 Email area (email index, mailboxes, message view)
- [ ] PC28 SVG editor (erp/svg-editor — runs after the 6.14 stages land)
- [ ] PC29 Carryover sweep: verified-real findings recorded by earlier PC stages as out of their scope (PC2+PC7: theme-init — 404/ErrorPage missing it, class-less first paint, Mantine persisting default "0" on first /erp mount; PC4: sign-in non-demo card 30rem overflow; PC5: header gear clips at 375px; PC6: collapsed nav rail clips the portaled 32rem panel leaving stray controls — verify intended design vs real papercut; plus anything later stages defer) — fix what is proven real, else mark (clean)
