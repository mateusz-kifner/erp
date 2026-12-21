import { useTranslation } from "@bluevoid/i18n"
import { cn } from "@/utils/cn"
import { IconSearch } from "@tabler/icons-react"
import { type ComponentProps, useId } from "react"

interface ApiListSearchProps extends ComponentProps<"input"> {
  onChangeValue?: (value: string) => void
}

function ApiListSearch(props: ApiListSearchProps) {
  const { className, onChangeValue, ...moreProps } = props
  const uuid = useId()
  const t = useTranslation()
  return (
    <div className={cn(className, "group relative w-full grow")}>
      <input
        name={`search${uuid}`}
        id={`search${uuid}`}
        className="h-9 max-h-screen w-full resize-none gap-2 overflow-hidden rounded-md border border-solid bg-background py-2 pr-4 pl-8 text-sm leading-normal break-words whitespace-pre-line outline-none placeholder:text-muted-foreground read-only:bg-transparent read-only:outline-none focus:border-sky-600 dark:outline-none dark:read-only:bg-transparent dark:read-only:outline-none dark:focus:border-sky-600 data-disabled:bg-transparent data-disabled:text-gray-500 dark:data-disabled:bg-transparent dark:data-disabled:text-gray-500"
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
