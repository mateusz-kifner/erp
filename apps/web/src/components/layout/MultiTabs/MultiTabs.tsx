import { lazy, Suspense, type ComponentProps } from "react"

// Legacy used `next/dynamic(..., { ssr: false })`; Vite/TanStack Start has no
// next/dynamic, so React.lazy stands in — the SSR render emits the fallback
// (same as ssr:false) and the client loads the real component.
const MultiTabsSSR = lazy(() => import("./MultiTabsSSR"))

type MultiTabsProps = ComponentProps<typeof MultiTabsSSR>

export default function MultiTabs(props: MultiTabsProps) {
  return (
    <Suspense fallback={<div />}>
      <MultiTabsSSR {...props} />
    </Suspense>
  )
}
