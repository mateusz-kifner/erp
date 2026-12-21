import type { RefObject } from "react"

// React 19's `useRef<T>(null)` returns `RefObject<T | null>` (the null
// branch is part of T now), so the parameter admits it.
function inputFocusAtEndOfLine(
  ref: RefObject<HTMLInputElement | HTMLTextAreaElement | null>
) {
  ref.current?.focus()
  if (ref.current?.selectionStart)
    ref.current.selectionStart = ref.current.value.length
}

export default inputFocusAtEndOfLine
