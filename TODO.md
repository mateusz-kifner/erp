
# TODO — BlueVoid ERP (next phase)

> The big-bang modernization TODO is complete — archived in `TODO.migration.md`. This file tracks operator-reported error fixing plus the open modernization items migrated to the bottom.

# error fixing
-[x] there is really annoying problem with left panel, icon that changes size with arrow. (from devtools:```<button type="button" class="inline-flex items-center justify-center gap-2 text-sm font-medium whitespace-nowrap ring-offset-background transition-colors focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 border border-input h-10 w-10 rounded-full border-none bg-black/40 hover:bg-black/60 hover:text-stone-50" data-tsd-source="/src/components/layout/Navigation/Navigation.tsx:197:15"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="tabler-icon tabler-icon-arrow-right stroke-gray-200" data-tsd-source="/src/components/layout/Navigation/Navigation.tsx:217:19"><path d="M5 12l14 0"></path><path d="M13 18l6 -6"></path><path d="M13 6l6 6"></path></svg></button>``` ) sometimes disappears when button is clicked.
-[ ] chat page -> new chat cannot select any user to chat with. why is that ?
-[ ] demo page can login for only one user add more variety, at least one per user role. (except admin, but allow login as admin if env DEMO_ADMIN="<email>" is set. You are supposed to make admin account with this email)

## Migrated from the modernization TODO (open items)

- [ ] 6.13 Operator-requested (added 2026-12-25): revise and improve the color picker in the application — it is lacking compared to previous versions of the app
- [ ] 6.14 Operator-requested (added 2026-12-25): SVG editor viewport revision (staged — see sub-items)
  - [ ] 6.14a Viewport must take ALL available width/height with the canvas rendered inside; canvas background color option + checkerboard option for transparency
  - [ ] 6.14b Rotation gizmo does not rotate with the object — fix; plus a way to reset rotation (6.14 item 3)
  - [ ] 6.14c Group right-sidebar properties — only options applicable to the current selection, canvas settings when nothing is selected (6.14 item 4)
  - [ ] 6.14d Context menu for selected components reproducing most Inkscape context-menu settings (6.14 item 2)
  - [ ] 6.14e Hue slider in the color picker not working (check whether 6.13 fixed it) (6.14 item 5)
  - [ ] 6.14f A way to set gradient and image as background (6.14 item 6)
-[ ] steal favicon and logo from /home/tyfon/Programming/Web/blog-tanstack/public/
