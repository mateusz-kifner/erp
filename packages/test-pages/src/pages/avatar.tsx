import { Avatar, AvatarFallback, AvatarImage } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestAvatar() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="With image (apps/web public asset) + fallback initials">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar className="h-16 w-16">
            <AvatarImage src="/logo.png" alt="BlueVoid logo" />
            <AvatarFallback>BV</AvatarFallback>
          </Avatar>
          <Avatar className="h-12 w-12">
            <AvatarFallback>BP</AvatarFallback>
          </Avatar>
          <Avatar className="h-10 w-10">
            <AvatarFallback>SM</AvatarFallback>
          </Avatar>
          <Avatar className="h-8 w-8">
            <AvatarFallback className="text-xs">XS</AvatarFallback>
          </Avatar>
        </div>
        <p className="text-xs text-muted-foreground">
          The first avatar loads /logo.png from the host app&apos;s public
          directory; when the image is missing (or fails) the fallback renders
          instead.
        </p>
      </TestSection>
    </div>
  )
}