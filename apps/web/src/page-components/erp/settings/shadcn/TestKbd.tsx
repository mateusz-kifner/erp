// 6.5 B5 (plan §7.5, C11) — gallery demo for the Kbd primitive (B1):
// single keys, a KbdGroup cluster (the cheat-sheet's row shape) and a
// key + label pairing.
import { Kbd, KbdGroup } from "@/components/ui/Kbd"
import { Card } from "@/components/ui/Card"

function TestKbd() {
  return (
    <Card className="bg-white p-2 dark:bg-stone-950">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <span className="flex items-center gap-1.5">
          <KbdGroup>
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </KbdGroup>
          <span>Search</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>?</Kbd>
          <span>Shortcut help</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Esc</Kbd>
          <span>Close</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Alt</Kbd>
          <Kbd>N</Kbd>
          <span>New element</span>
        </span>
      </div>
    </Card>
  )
}

export default TestKbd