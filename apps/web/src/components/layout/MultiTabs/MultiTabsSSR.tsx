/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { useIsMobile } from "@/hooks/useIsMobile"
import { type UseListStateHandlers, useResizeObserver } from "@mantine/hooks"
import { Portal } from "@radix-ui/react-portal"
import {
  Children,
  type Dispatch,
  type MouseEvent,
  type ReactElement,
  type SetStateAction,
  cloneElement,
  useEffect,
  useRef,
  useState,
} from "react"
import {
  MultiTabsContextProvider,
  useMultiTabsContext,
} from "./multiTabsContext"

interface MultiTabsProps {
  children: ReactElement | ReactElement[]
  active: number | undefined
  setActive: Dispatch<SetStateAction<number | undefined>>
  pinned?: number[]
  pinnedHandler?: UseListStateHandlers<number>
}

function MultiTabs(props: MultiTabsProps) {
  const { children, pinned, pinnedHandler, ...multiTabsState } = props
  const innerRef = useRef<HTMLDivElement>(null)
  const [outerRef, outerRect] = useResizeObserver()
  // Hydration guard (recorded deviation): SSR has no `document`, so the
  // server render returns null below; without this guard the client's
  // FIRST render would mount the Portal into #HeaderTabs while the
  // hydrated HTML contains nothing there — a hydration mismatch React
  // only recovers from by regenerating the tree (dev throws). Rendering
  // the portal after mount reproduces the legacy
  // `next/dynamic(..., { ssr: false })` semantics exactly: the tab strip
  // is client-only.
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])

  const isMobile = useIsMobile()
  const portalContainer: HTMLElement =
    // biome-ignore lint/style/noNonNullAssertion: If this doesn't exist app should crash
    globalThis?.document?.querySelector("#HeaderTabs")!
  if (!mounted || !portalContainer) return null

  return (
    <MultiTabsContextProvider
      pinned={pinned ?? []}
      pinnedHandler={
        pinnedHandler ?? {
          append: () => {},
          apply: () => {},
          applyWhere: () => {},
          filter: () => {},
          insert: () => {},
          pop: () => {},
          prepend: () => {},
          remove: () => {},
          reorder: () => {},
          setItem: () => {},
          setItemProp: () => {},
          setState: () => {},
          shift: () => {},
          swap: () => {},
        }
      }
      {...multiTabsState}
    >
      <Portal
        container={portalContainer}
        className="relative overflow-hidden"
        ref={outerRef}
      >
        <div
          className={
            isMobile
              ? "flex w-full flex-col gap-2 px-4"
              : "flex h-14 w-fit items-end px-4"
          }
          ref={innerRef}
        >
          <MultiTabsContent parentWidth={outerRect.width}>
            {children}
          </MultiTabsContent>
        </div>
      </Portal>
    </MultiTabsContextProvider>
  )
}

function MultiTabsContent(props: {
  children: ReactElement | ReactElement[]
  parentWidth: number
}) {
  const { children, parentWidth } = props
  const { tabsMaxWidth, togglePin, setActive, pinned } = useMultiTabsContext()
  const [small, setSmall] = useState(false)
  const childrenMaxWidth =
    tabsMaxWidth.reduce((p, n) => p + n, 0) + tabsMaxWidth.length * 32

  useEffect(() => {
    if (parentWidth > 0) {
      if (childrenMaxWidth > 0) {
        setSmall(parentWidth < childrenMaxWidth)
      }
    }
  }, [parentWidth, childrenMaxWidth])

  return (
    <>
      {Children.map(children, (child, index) => {
        const isPinned = pinned.indexOf(index) !== -1
        if (!child) return null
        // React 19's bare `ReactElement` defaults P to `unknown`; the
        // record keeps `cloneElement` permissive for the injected props.
        return cloneElement(child as ReactElement<Record<string, any>>, {
          index:
            typeof (child as { props: Record<string, any> }).props?.index ===
            "number"
              ? (child as { props: { index: number } }).props.index
              : index,
          onContextMenu: (e: MouseEvent<HTMLButtonElement>) => {
            e.preventDefault()
            togglePin(index)
          },
          onClick:
            typeof (child as { props: Record<string, any> }).props?.onClick ===
            "function"
              ? (child as { props: { onClick: () => void } }).props.onClick
              : () => {
                  !isPinned && setActive(index)
                },
          onMouseDown:
            typeof (child as { props: Record<string, any> }).props
              ?.onMouseDown === "function"
              ? (child as { props: { onMouseDown: () => void } }).props
                  .onMouseDown
              : (e: MouseEvent<HTMLButtonElement>) => {
                  if (e.button === 1) {
                    ;(
                      child as {
                        props?: { onMiddleClick?: (e: any) => void }
                      }
                    ).props?.onMiddleClick?.(e)
                  }
                },
          small,
          // React 19 types: Children.map's callback arg is ReactNode, so
          // `child.props` needs the same cast the lines above use.
          ...(child as { props?: Record<string, any> }).props,
        })
      })}
    </>
  )
}

export default MultiTabs
