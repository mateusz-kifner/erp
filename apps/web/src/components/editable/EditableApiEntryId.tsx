import { useEffect, useState, type CSSProperties } from "react"

import { useId } from "@mantine/hooks"
import { IconExternalLink, IconTrashX } from "@tabler/icons-react"
import _ from "lodash"
import { Link } from "@tanstack/react-router"

import Button, { buttonVariants } from "@/components/ui/Button"
import { useTranslation } from "@bluevoid/i18n"

import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/Dialog"
import { Label } from "@/components/ui/Label"
import type EditableInput from "@/types/EditableInput"
import { cn } from "@/utils/cn"
import ApiList from "../ApiList"
import { useEditableContext } from "./Editable"
import { trpc } from "@/lib/trpc"
import navigationData from "../layout/Navigation/navigationData"

interface EditableApiEntryProps<T> extends EditableInput<number | null> {
  entryName: string
  // Element: React.ElementType;
  copyProvider?: (value: T | null) => string | undefined
  style?: CSSProperties
  listProps?: any
  linkEntry?: boolean
  helpTooltip?: string
  allowClear?: boolean
}

const EditableApiEntry = <T extends Record<string, any>>(
  props: EditableApiEntryProps<T>
) => {
  const {
    label,
    value,
    onSubmit,
    disabled,
    required,
    // Element,
    entryName,
    copyProvider = () => "",
    // style,
    linkEntry,
    helpTooltip,
    allowClear,
  } = useEditableContext(props)

  const { data } = trpc[entryName as "customer"].getById.useQuery(
    value as number,
    {
      enabled: value !== undefined && value !== null,
    }
  )

  const [apiEntryId, setApiEntryId] = useState<any>(value)
  const [prev, setPrev] = useState<any>(apiEntryId)
  const [open, setOpen] = useState<boolean>(false)
  const uuid = useId()
  const copyValue = copyProvider((data as unknown as T) ?? null)
  const t = useTranslation()

  useEffect(() => {
    setApiEntryId(value)
    setPrev(value)
  }, [value])

  useEffect(() => {
    if (_.isEqual(apiEntryId, prev)) return

    onSubmit?.(apiEntryId)
    setPrev(apiEntryId)
  }, [apiEntryId])

  const gradient =
    navigationData?.[entryName as keyof typeof navigationData]?.gradient

  const color =
    navigationData?.[entryName as keyof typeof navigationData]?.gradient?.to

  const gradientCSS = `linear-gradient(${gradient?.deg ?? 0}deg, ${
    gradient ? `${gradient.to}33` : color
  },${gradient ? `${gradient.from}33` : color} )`

  const columns = ["name"]
  const columnsExpanded = ["name"]
  // const columnsExpanded = Object.keys(global_properties).filter(
  //   (v) => !v.endsWith("ById"),
  // );

  return (
    <div>
      <Label
        label={label}
        copyValue={apiEntryId && copyValue ? copyValue : ""}
        required={required}
        helpTooltip={helpTooltip}
      />

      <Dialog
        open={open}
        onOpenChange={(open) => !disabled && setOpen(open)}
        // onClose={() => setOpen(false)}
        // contentProps={{
        //   className: "w-[30rem] max-w-screen min-h-[50rem] max-h-screen",
        // }}
      >
        <DialogTrigger asChild>
          {entryName ? (
            <div
              key={uuid}
              className={`relative flex overflow-hidden rounded border border-solid${
                open ? "border-sky-600 dark:border-sky-600" : "border-border"
              }`}
            >
              <div
                onClick={() => !disabled && setOpen(true)}
                // value={data}
                // disabled={disabled}
              >
                {/* Legacy bug preserved (recorded): the `customers` table
                    has no `name` column (username/firstname/lastname
                    instead), so the legacy app rendered `undefined` here
                    too. The cast keeps the runtime identical. */}
                {(data as unknown as { name?: string } | undefined)?.name}
              </div>
              {linkEntry && value && (
                <div className="absolute top-1/2 right-3 -translate-y-1/2">
                  <Link
                    // The template path can't be proven against the
                    // registered route union (entryName is the dynamic
                    // router namespace); the runtime URL is
                    // /erp/<entryName>/:id, which the $id routes cover.
                    to={`/erp/${entryName}/${value}` as never}
                    className={cn(
                      buttonVariants({ size: "icon", variant: "ghost" }),
                      ""
                    )}
                    tabIndex={-1}
                  >
                    <IconExternalLink size={18} />
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="text-red-500">
              Entry Name not valid or element was not defined in mapping
            </div>
          )}
        </DialogTrigger>
        <DialogContent>
          <div className="h-8">
            {allowClear ? (
              <Button
                onClick={() => {
                  setOpen(false)
                  onSubmit?.(null)
                }}
                leftSection={<IconTrashX size={12} />}
                className="h-8 p-3 text-xs"
              >
                {t.clear}
              </Button>
            ) : undefined}
          </div>
          {entryName ? (
            <ApiList
              columns={columns}
              columnsExpanded={columnsExpanded}
              filterKeys={["name"]}
              entryName={entryName ?? ""}
              selectedColor={gradient ? gradientCSS : undefined}
              onChange={(id) => {
                setOpen(false)
                setApiEntryId(id)
              }}
            />
          ) : (
            // <ApiList
            //   entryName={entryName ?? ""}
            //   ListItem={Element}
            //   label={
            //     entryName
            //       ? _.capitalize(
            //           (
            //             t[entryName as keyof typeof t] as {
            //               singular: string;
            //               plural: string;
            //             }
            //           )?.plural,
            //         )
            //       : undefined
            //   }
            //   onChange={(value) => {
            //     setOpen(false);
            //     setApiEntryId(value.id);
            //   }}
            //   excludeKey="name"
            //   excludeValue="Szablon"
            //   {...listProps}
            // />
            <div className="text-red-500">
              Entry Name not valid or element was not defined in mapping
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default EditableApiEntry
