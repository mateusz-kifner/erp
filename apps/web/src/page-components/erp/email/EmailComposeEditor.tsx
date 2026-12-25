// S13 (step 6.4, plan §4.4) — the compose rich-text editor: the SAME
// tiptap extension set and toolbar control-table pattern as
// EditableRichTextSSR.tsx (StarterKit + Underline + Link + Superscript +
// Subscript + Highlight + TextAlign; the grouped button row), but
// STANDALONE — no `Editable` context (that API's focus/submit semantics
// don't fit a compose surface; the plan records the deviation instead of
// contorting EditableRichTextSSR). Toolbar labels are real i18n strings
// (the legacy table's raw key titles were a quirk, not a pattern).
//
// The editor is uncontrolled after mount: `initialHtml` seeds it once
// (compose fetches its prefill BEFORE mounting this component, so the
// seed never changes mid-session), every edit flows out through
// `onChange(editor.getHTML())` for the autosave/send pipeline.
import { useTranslation } from "@bluevoid/i18n"
import Highlight from "@tiptap/extension-highlight"
import Link from "@tiptap/extension-link"
import Subscript from "@tiptap/extension-subscript"
import Superscript from "@tiptap/extension-superscript"
import TextAlign from "@tiptap/extension-text-align"
import Underline from "@tiptap/extension-underline"
import StarterKit from "@tiptap/starter-kit"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import {
  IconAlignCenter,
  IconAlignJustified,
  IconAlignLeft,
  IconAlignRight,
  IconBold,
  IconClearFormatting,
  IconH1,
  IconH2,
  IconH3,
  IconH4,
  IconH5,
  IconH6,
  IconHighlight,
  IconItalic,
  IconList,
  IconListNumbers,
  IconStrikethrough,
  IconSubscript,
  IconSuperscript,
  IconUnderline,
} from "@tabler/icons-react"
import type { ReactNode } from "react"

import Button from "@/components/ui/Button"
import { cn } from "@/utils/cn"

type ToolbarLabel =
  | "clear_formatting"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "subscript"
  | "superscript"
  | "highlight"
  | "align_left"
  | "align_center"
  | "align_right"
  | "align_justify"
  | "bullet_list"
  | "ordered_list"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"

interface ToolbarControl {
  label: ToolbarLabel
  icon: ReactNode
  isActive?: { name: string; attributes?: Record<string, unknown> }
  operation: { name: string; attributes?: unknown }
}

/**
 * The control table — the legacy table's ACTIVE controls (the commented
 * -out ones stay out), same grouping: the clear-formatting outlier, then
 * marks / alignment / lists / headings.
 */
const controls: (ToolbarControl | ToolbarControl[])[] = [
  {
    label: "clear_formatting",
    icon: <IconClearFormatting strokeWidth={1.5} size={18} />,
    operation: { name: "unsetAllMarks" },
  },
  [
    {
      label: "bold",
      icon: <IconBold strokeWidth={1.5} size={18} />,
      isActive: { name: "bold" },
      operation: { name: "toggleBold" },
    },
    {
      label: "italic",
      icon: <IconItalic strokeWidth={1.5} size={18} />,
      isActive: { name: "italic" },
      operation: { name: "toggleItalic" },
    },
    {
      label: "underline",
      icon: <IconUnderline strokeWidth={1.5} size={18} />,
      isActive: { name: "underline" },
      operation: { name: "toggleUnderline" },
    },
    {
      label: "strike",
      icon: <IconStrikethrough strokeWidth={1.5} size={18} />,
      isActive: { name: "strike" },
      operation: { name: "toggleStrike" },
    },
    {
      label: "subscript",
      icon: <IconSubscript strokeWidth={1.5} size={18} />,
      isActive: { name: "subscript" },
      operation: { name: "toggleSubscript" },
    },
    {
      label: "superscript",
      icon: <IconSuperscript strokeWidth={1.5} size={18} />,
      isActive: { name: "superscript" },
      operation: { name: "toggleSuperscript" },
    },
    {
      label: "highlight",
      icon: <IconHighlight strokeWidth={1.5} size={18} />,
      isActive: { name: "highlight" },
      operation: { name: "toggleHighlight" },
    },
  ],
  [
    {
      label: "align_left",
      icon: <IconAlignLeft strokeWidth={1.5} size={18} />,
      operation: { name: "setTextAlign", attributes: "left" },
    },
    {
      label: "align_center",
      icon: <IconAlignCenter strokeWidth={1.5} size={18} />,
      operation: { name: "setTextAlign", attributes: "center" },
    },
    {
      label: "align_right",
      icon: <IconAlignRight strokeWidth={1.5} size={18} />,
      operation: { name: "setTextAlign", attributes: "right" },
    },
    {
      label: "align_justify",
      icon: <IconAlignJustified strokeWidth={1.5} size={18} />,
      operation: { name: "setTextAlign", attributes: "justify" },
    },
  ],
  [
    {
      label: "bullet_list",
      icon: <IconList strokeWidth={1.5} size={18} />,
      isActive: { name: "bulletList" },
      operation: { name: "toggleBulletList" },
    },
    {
      label: "ordered_list",
      icon: <IconListNumbers strokeWidth={1.5} size={18} />,
      isActive: { name: "orderedList" },
      operation: { name: "toggleOrderedList" },
    },
  ],
  [
    {
      label: "h1",
      icon: <IconH1 strokeWidth={1.5} size={18} />,
      isActive: { name: "heading", attributes: { level: 1 } },
      operation: { name: "toggleHeading", attributes: { level: 1 } },
    },
    {
      label: "h2",
      icon: <IconH2 strokeWidth={1.5} size={18} />,
      isActive: { name: "heading", attributes: { level: 2 } },
      operation: { name: "toggleHeading", attributes: { level: 2 } },
    },
    {
      label: "h3",
      icon: <IconH3 strokeWidth={1.5} size={18} />,
      isActive: { name: "heading", attributes: { level: 3 } },
      operation: { name: "toggleHeading", attributes: { level: 3 } },
    },
    {
      label: "h4",
      icon: <IconH4 strokeWidth={1.5} size={18} />,
      isActive: { name: "heading", attributes: { level: 4 } },
      operation: { name: "toggleHeading", attributes: { level: 4 } },
    },
    {
      label: "h5",
      icon: <IconH5 strokeWidth={1.5} size={18} />,
      isActive: { name: "heading", attributes: { level: 5 } },
      operation: { name: "toggleHeading", attributes: { level: 5 } },
    },
    {
      label: "h6",
      icon: <IconH6 strokeWidth={1.5} size={18} />,
      isActive: { name: "heading", attributes: { level: 6 } },
      operation: { name: "toggleHeading", attributes: { level: 6 } },
    },
  ],
]

/**
 * Run one toolbar operation on the editor chain. The legacy table calls
 * `editor.chain().focus()[name](attributes).run()` behind @ts-ignore;
 * this keeps the dynamic-dispatch pattern without `any` — the chain is
 * cast to a record of tiptap command functions (the names above are all
 * real StarterKit/extension commands).
 */
function runOperation(
  editor: Editor,
  operation: ToolbarControl["operation"],
): void {
  const chain = editor.chain().focus() as unknown as Record<
    string,
    (attributes?: unknown) => { run: () => boolean }
  >
  chain[operation.name]?.(operation.attributes)?.run()
}

interface EmailComposeEditorProps {
  /** Seeds the editor ONCE at mount (compose prefills before mounting). */
  initialHtml: string
  /** Every edit — the autosave/send pipeline consumes the HTML. */
  onChange: (html: string) => void
  /** Accessible name for the contenteditable region. */
  ariaLabel: string
}

function EmailComposeEditor({
  initialHtml,
  onChange,
  ariaLabel,
}: EmailComposeEditorProps) {
  const t = useTranslation()
  const labels = t.emailClient.compose.toolbar

  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      Link,
      Superscript,
      Subscript,
      Highlight,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
    ],
    editorProps: {
      attributes: {
        // §4.4: the compose editor is ≥ 40vh. `editor` is the legacy
        // surface class (kept for parity; it carries no CSS of its own).
        class: "editor m-0 min-h-[40vh] w-full p-3 text-sm focus:outline-none",
        "aria-label": ariaLabel,
      },
    },
    content: initialHtml,
    onUpdate: ({ editor: updated }) => {
      onChange(updated.getHTML())
    },
  })

  return (
    <div className="flex flex-col">
      <div
        className="flex flex-wrap gap-2 border-b p-2"
        aria-label={t.emailClient.compose.toolbar.aria_label}
      >
        {controls.map((control, index) => {
          if (Array.isArray(control)) {
            return (
              <div key={index} className="flex">
                {control.map((item) => (
                  <Button
                    key={item.label}
                    type="button"
                    size="icon"
                    variant="outline"
                    className={cn(
                      "h-8 w-8 rounded-none border-l-0 first:rounded-l-md first:border-l last:rounded-r-md",
                      item.isActive &&
                        editor?.isActive(
                          item.isActive.name,
                          item.isActive.attributes,
                        ) &&
                        "bg-black/10 dark:bg-white/20",
                    )}
                    aria-label={labels[item.label]}
                    aria-pressed={
                      item.isActive
                        ? editor?.isActive(
                            item.isActive.name,
                            item.isActive.attributes,
                          )
                        : undefined
                    }
                    title={labels[item.label]}
                    onClick={() => editor && runOperation(editor, item.operation)}
                  >
                    {item.icon}
                  </Button>
                ))}
              </div>
            )
          }
          return (
            <Button
              key={control.label}
              type="button"
              size="icon"
              variant="outline"
              className={cn(
                "h-8 w-8",
                control.isActive &&
                  editor?.isActive(control.isActive.name) &&
                  "bg-black/10 dark:bg-white/20",
              )}
              aria-label={labels[control.label]}
              aria-pressed={
                control.isActive
                  ? editor?.isActive(control.isActive.name)
                  : undefined
              }
              title={labels[control.label]}
              onClick={() => editor && runOperation(editor, control.operation)}
            >
              {control.icon}
            </Button>
          )
        })}
      </div>
      <div className="min-h-[40vh]">
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}

export default EmailComposeEditor