import { IconArrowLeft } from "@tabler/icons-react"
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"

import { cn } from "@bluevoid/ui"

import type { TestPageMeta } from "./registry"

/** Shared page chrome: back link, title, description. */
export function TestPageShell({
  meta,
  children,
}: {
  meta: TestPageMeta
  children: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6 pb-24">
      <div className="flex flex-col gap-2">
        <Link
          to="/test"
          className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <IconArrowLeft className="size-4" />
          All components
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{meta.title}</h1>
        {meta.description !== undefined && (
          <p className="max-w-3xl text-sm text-muted-foreground">
            {meta.description}
          </p>
        )}
      </div>
      {children}
    </div>
  )
}

/** A titled block inside a page — the demos group their examples this way. */
export function TestSection({
  title,
  children,
  className,
}: {
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}