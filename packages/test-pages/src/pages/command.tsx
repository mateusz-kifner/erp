import { useState } from "react"

import { IconCheck, IconCommand } from "@tabler/icons-react"

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

const FRAMEWORKS = [
  { value: "tanstack", label: "TanStack" },
  { value: "next", label: "Next.js" },
  { value: "astro", label: "Astro" },
  { value: "remix", label: "Remix" },
]

export default function TestCommand() {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Inline — searchable list with a shortcut hint">
        <Command className="rounded-md border">
          <CommandInput placeholder="Type to search…" />
          <CommandList>
            <CommandEmpty>No framework found.</CommandEmpty>
            <CommandGroup heading="Frameworks">
              {FRAMEWORKS.map((framework) => (
                <CommandItem
                  key={framework.value}
                  value={framework.value}
                  onSelect={(value) => setSelected(value)}
                >
                  {framework.label}
                  <CommandShortcut>⌘{framework.label[0]}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Tools">
              <CommandItem value="calendar">Calendar</CommandItem>
              <CommandItem value="settings">Settings</CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
        <p className="text-xs text-muted-foreground">onSelect → {selected}</p>
      </TestSection>

      <TestSection title="CommandDialog — the cmdk combobox pattern">
        <button
          type="button"
          className="flex w-fit items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent"
          onClick={() => setOpen(true)}
        >
          <IconCommand className="size-4" />
          Open command dialog
        </button>
        <CommandDialog open={open} onOpenChange={setOpen}>
          <CommandInput placeholder="Type a command or search…" />
          <CommandList>
            <CommandEmpty>No results found.</CommandEmpty>
            <CommandGroup heading="Suggestions">
              <CommandItem
                value="profile"
                onSelect={() => {
                  setSelected("profile")
                  setOpen(false)
                }}
              >
                <IconCheck className="size-4" />
                Profile
              </CommandItem>
              <CommandItem
                value="tasks"
                onSelect={() => {
                  setSelected("tasks")
                  setOpen(false)
                }}
              >
                <IconCheck className="size-4" />
                Tasks
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </CommandDialog>
      </TestSection>
    </div>
  )
}