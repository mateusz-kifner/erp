import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestResizable() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Horizontal + nested vertical — drag the handles">
        <ResizablePanelGroup
          direction="horizontal"
          className="max-w-2xl rounded-lg border"
        >
          <ResizablePanel defaultSize={50}>
            <div className="flex h-52 items-center justify-center p-6">
              <span className="font-semibold">One</span>
            </div>
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize={50}>
            <ResizablePanelGroup direction="vertical">
              <ResizablePanel defaultSize={25}>
                <div className="flex h-full items-center justify-center p-6">
                  <span className="font-semibold">Two</span>
                </div>
              </ResizablePanel>
              <ResizableHandle />
              <ResizablePanel defaultSize={75}>
                <div className="flex h-full items-center justify-center p-6">
                  <span className="font-semibold">Three</span>
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>
        </ResizablePanelGroup>
      </TestSection>
    </div>
  )
}