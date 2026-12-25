// SvgEditorPage.tsx — the editor page shell (step 6.8, stage S7; design:
// docs/svg-editor-plan.md §5.2): toolbar on top, canvas area in the middle
// (scroll/center), right column at the side (S9 layers panel, then the S8
// properties panel — the §5.2 order). TODO 6.14c: the right column's
// selection-aware section IS the properties panel — it delegates to
// CanvasSizeControls (canvas settings) when NOTHING is selected, so the
// standalone canvas-size mount below the panel is gone.
// S11: the file cluster (§5.2 [new][open][download]) is wired HERE — the
// page owner composes the persistence controller (S10 handoff note 1) with
// file-io (open/download, §4.1/§4.2) — and the §5.4 Announcer regions
// mount beside the toolbar (visually hidden, a11y tree only).
//
// PAGE OWNER (§3.4 rule 1 / S6 handoff note 1): the editor instance (store
// facade + tool registry) is created HERE with useState factories — never
// module singletons (SSR request hygiene; the pinned server snapshot is the
// deterministic initial document) — and handed to Toolbar, SvgCanvas and
// PropertiesPanel. One instance per mounted page.
//
// Layout (recorded S7 judgments, all in the commit body):
//   - Height `h-[calc(100vh-3.5rem)]` — the plan's §5.2 literal (the
//     calendar/chat pattern; LayoutERP's main is pt-14).
//   - Canvas area (TODO 6.14a revision): the viewport pane takes ALL
//     available width/height (`flex-1`, `overflow-hidden`, no padding) and
//     the <svg> fills IT — the document canvas renders inside the viewport
//     as the renderer's page rect, centered on first measure. The old
//     fixed-size-canvas-in-a-centered-scroll-box layout is gone; pan/zoom
//     navigate (space-drag + wheel), scroll never appears.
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
        {/* 6.14a: the viewport pane — ALL available width/height, no padding
            dead space, no scroll (the svg fills it and pan/zoom navigate).
            The workspace tone stays on the pane; the svg is transparent
            outside the page rect. */}
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-muted/40">
          <SvgCanvas facade={facade} registry={registry} />
        </div>
        <aside className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t bg-card p-3 lg:w-72 lg:border-t-0 lg:border-l">
          {/* §5.2 order (S7/S8 handoff note 1): layers ABOVE properties.
              TODO 6.14c: the properties panel hosts the canvas settings
              (CanvasSizeControls) itself when nothing is selected. */}
          <LayersPanel facade={facade} />
          <PropertiesPanel facade={facade} />
        </aside>
      </div>
    </div>
  )
}
