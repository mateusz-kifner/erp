import { createFileRoute, redirect } from "@tanstack/react-router"

import { SvgEditorPage } from "@bluevoid/svg-editor/page"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/svg-editor` — the SVG editor (step 6.8, docs/svg-editor-plan.md
 * §5.1): a GREENFIELD route (no legacy page; the chat precedent — the gate
 * is the plan's stated `requireEmployee`, the authenticated-ERP-screen
 * convention like every `/erp/*` page). The route is thin (calendar's
 * shape): the gate + redirect here, the whole page body lives in the
 * editor package's UI layer (packages/svg-editor/src/ui — PC33 moved the
 * whole editor, UI included, out of the app; the app keeps only this
 * route).
 *
 * The editor has NO server surface (no schema, no router — §2 #27), so
 * there is nothing to load besides the gate; the editor instance is
 * created per-mount by SvgEditorPage (§3.4 rule 1).
 */
export const Route = createFileRoute("/erp/svg-editor")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: SvgEditorRoute,
})

function SvgEditorRoute() {
  return <SvgEditorPage />
}
