// SvgEditorPage.tsx — the editor page shell (step 6.8, stage S7; design:
// docs/svg-editor-plan.md §5.2): toolbar on top, canvas area in the middle
// (scroll/center), right column at the side (S9 layers panel, then the S8
// properties panel, then the canvas-size controls — the §5.2 order).
// S11: the file cluster (§5.2 [new][open][download]) is wired HERE — the
// page owner composes the persistence controller (S10 handoff note 1) with
// file-io (open/download, §4.1/§4.2) — and the §5.4 Announcer regions
// mount beside the toolbar (visually hidden, a11y tree only).
//
// PAGE OWNER (§3.4 rule 1 / S6 handoff note 1): the editor instance (store
// facade + tool registry) is created HERE with useState factories — never
// module singletons (SSR request hygiene; the pinned server snapshot is the
// deterministic initial document) — and handed to Toolbar, SvgCanvas and
// CanvasSizeControls. One instance per mounted page.
//
// Layout (recorded S7 judgments, all in the commit body):
//   - Height `h-[calc(100vh-3.5rem)]` — the plan's §5.2 literal (the
//     calendar/chat pattern; LayoutERP's main is pt-14).
//   - Canvas area: overflow-auto + `safe center` alignment on BOTH axes —
//     the fixed-size canvas (default 800×600, §5.2) centers while it fits
//     and falls back to top-left when a larger canvas overflows (plain
//     `center` would make the overflowed start edge unreachable).
//   - Right column: w-72 at lg+ (border-l), full-width stacked BELOW the
//     canvas under lg (border-t) — plain Tailwind variants, no Sheet
//     (§5.2 "desktop-first … stacks below the canvas under lg").
//   - The canvas-area workspace tone (bg-muted/40) makes the white canvas
//     read as a surface; the svg's own chrome (white bg + ring + touch-
//     none/select-none) is S6's provisional styling ADOPTED AS FINAL per
//     S6 handoff note 4 (S7 owns the area layout; the classes stay).
//
// i18n: REMOVED by operator decision — hard-coded English strings only
// (§5.3 convention); this file carries no user-facing strings.
import { useCallback, useState } from "react"
import {
  createDefaultToolRegistry,
  createEditorStore,
} from "@bluevoid/svg-editor"

import { Announcer } from "./Announcer"
import { CanvasSizeControls } from "./CanvasSizeControls"
import { useDraftPersistence } from "./draft-persistence"
import { useFileIo } from "./file-io"
import { LayersPanel } from "./LayersPanel"
import { PropertiesPanel } from "./PropertiesPanel"
import { SvgCanvas } from "./SvgCanvas"
import { Toolbar } from "./Toolbar"

export function SvgEditorPage() {
  // Per-instance factories (§3.4 rule 1) — the toolbar needs the registry
  // at page level (S6 handoff note 1).
  const [facade] = useState(() => createEditorStore())
  const [registry] = useState(() => createDefaultToolRegistry())

  // Autosave + client-only restore (S10, §2.1.4) — mounted at the PAGE OWNER
  // (S9 handoff note 1): a subscriber beside the panels, never a fourth
  // source of state. S11: the controller is CAPTURED (S10 handoff note 1) —
  // its newDocument() is the toolbar's New signal.
  const persistence = useDraftPersistence(facade)

  // File I/O (S11, §4.1/§4.2) — one controller per facade, event-driven
  // (no effect to mount; the hook is an identity wrapper).
  const fileIo = useFileIo(facade)

  // The New button (S10 handoff note 1 — binding): ONE atomic call through
  // the persistence controller (reset + cancel the pending write + remove
  // the draft key), NEVER commands.reset() directly. clearSourceName keeps
  // §4.1's naming honest: a download after New is "drawing.svg", not the
  // last opened file's name.
  const handleNew = useCallback(() => {
    fileIo.clearSourceName()
    persistence.newDocument()
  }, [fileIo, persistence])

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col">
      {/* §5.4 announcement regions — sr-only, mounted before anything can
          change so the live regions exist from first paint. */}
      <Announcer facade={facade} registry={registry} />
      <Toolbar
        facade={facade}
        registry={registry}
        onNew={handleNew}
        onOpenFile={fileIo.openFile}
        onDownload={fileIo.download}
      />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 [align-items:safe_center] [justify-content:safe_center] overflow-auto bg-muted/40 p-6">
          <SvgCanvas facade={facade} registry={registry} />
        </div>
        <aside className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t bg-card p-3 lg:w-72 lg:border-t-0 lg:border-l">
          {/* §5.2 order (S7/S8 handoff note 1): layers ABOVE properties. */}
          <LayersPanel facade={facade} />
          <PropertiesPanel facade={facade} />
          <CanvasSizeControls facade={facade} />
        </aside>
      </div>
    </div>
  )
}
