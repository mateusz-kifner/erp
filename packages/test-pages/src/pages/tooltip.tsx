import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestTooltip() {
  return (
    <TooltipProvider>
      <div className="flex flex-col gap-8">
        <TestSection title="Hover (or focus) the triggers">
          <div className="flex flex-wrap items-center gap-6">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline">Top</Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Add to library</p>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline">Bottom</Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <p>Add to library</p>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline">Left</Button>
              </TooltipTrigger>
              <TooltipContent side="left">
                <p>Add to library</p>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline">Right</Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p>Add to library</p>
              </TooltipContent>
            </Tooltip>
          </div>
        </TestSection>

        <TestSection title="Delay + disabled">
          <div className="flex flex-wrap items-center gap-6">
            {/* delayDuration lives on the provider, not the content */}
            <TooltipProvider delayDuration={1000}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline">delayDuration 1000</Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>I open after a second</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            <Tooltip open={false}>
              <TooltipTrigger asChild>
                <Button variant="outline">Disabled</Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Never shown</p>
              </TooltipContent>
            </Tooltip>
          </div>
        </TestSection>
      </div>
    </TooltipProvider>
  )
}