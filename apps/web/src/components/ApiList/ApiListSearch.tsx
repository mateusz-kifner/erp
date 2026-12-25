import { useTranslation } from "@bluevoid/i18n"
import { cn } from "@/utils/cn"
import { IconSearch } from "@tabler/icons-react"
import { type ComponentProps, useId } from "react"

import { Input } from "@/components/ui/Input"

interface ApiListSearchProps extends ComponentProps<"input"> {
  onChangeValue?: (value: string) => void
}

function ApiListSearch(props: ApiListSearchProps) {
  const { className, onChangeValue, ...moreProps } = props
  const uuid = useId()
  const t = useTranslation()
  return (
    <div className={cn(className, "group relative w-full grow")}>
      {/* 6.5 B4 (plan C7): the raw legacy input becomes the Input
          primitive — token styling (rounded-md/border-input, focus ring
          instead of border-sky-600, disabled opacity instead of
          gray-500; recorded delta per plan §7.4). The h-9 height + the
          pl-8/pr-4 icon padding are kept (the overlay icon stays); the
          legacy resize/overflow/whitespace classes were input no-ops. */}
      <Input
        name={`search${uuid}`}
        id={`search${uuid}`}
        className="h-9 pr-4 pl-8"
        type="text"
        onChange={(e) => onChangeValue?.(e.target.value)}
        placeholder={`${t.search}...`}
        {...moreProps}
      />
      <IconSearch
        className="absolute top-1/2 left-1 -translate-y-1/2 stroke-input group-focus-within:stroke-muted-foreground"
        size={24}
      />
    </div>
  )
}

export default ApiListSearch
