import { lazy, Suspense, type ComponentProps } from "react"

// Legacy used `next/dynamic(..., { ssr: false })`; Vite/TanStack Start has no
// next/dynamic, so React.lazy stands in — the SSR render emits the fallback
// (same as ssr:false) and the client loads the real component.
const EditableRichTextSSR = lazy(() => import("./EditableRichTextSSR"))

type EditableRichTextProps = ComponentProps<typeof EditableRichTextSSR>

export default function EditableRichText(props: EditableRichTextProps) {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center" style={{ height: 100 }}>
          Lodaing ...
        </div>
      }
    >
      <EditableRichTextSSR {...props} />
    </Suspense>
  )
}
