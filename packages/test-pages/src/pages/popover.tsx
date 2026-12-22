import { useState } from "react"

import {
  Button,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Slider,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestPopover() {
  const [width, setWidth] = useState("w-80")
  const [opacity, setOpacity] = useState([0.8])

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Open the popover — nested interactive controls">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline">Open popover</Button>
          </PopoverTrigger>
          <PopoverContent className={width}>
            <div className="flex flex-col gap-4">
              <h4 className="text-sm leading-none font-medium">Dimensions</h4>
              <p className="text-xs text-muted-foreground">
                Set the dimensions for the layer.
              </p>
              <div className="grid grid-cols-3 items-center gap-4">
                <Label htmlFor="popover-width" className="text-xs">
                  Width
                </Label>
                <Slider
                  value={[opacity[0] ?? 0.5]}
                  onValueChange={setOpacity}
                  max={1}
                  step={0.05}
                  className="col-span-2"
                />
                <span className="text-xs text-muted-foreground">
                  opacity {opacity[0]?.toFixed(2)}
                </span>
              </div>
              <div className="flex gap-2">
                {["w-64", "w-80", "w-96"].map((size) => (
                  <Button
                    key={size}
                    size="sm"
                    variant={width === size ? "default" : "outline"}
                    onClick={() => setWidth(size)}
                  >
                    {size}
                  </Button>
                ))}
              </div>
            </div>
          </PopoverContent>
        </Popover>
        <p className="text-xs text-muted-foreground">
          content width → {width} (applies to the open popover)
        </p>
      </TestSection>
    </div>
  )
}