import { useState } from "react"

import { Label, Switch } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestSwitch() {
  const [airplane, setAirplane] = useState(false)
  const [notifications, setNotifications] = useState(true)

  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <TestSection title="Controlled — flip the switches">
        <div className="flex items-center gap-2">
          <Switch
            id="switch-airplane"
            checked={airplane}
            onCheckedChange={setAirplane}
          />
          <Label htmlFor="switch-airplane">Airplane mode</Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch
            id="switch-notifications"
            checked={notifications}
            onCheckedChange={setNotifications}
          />
          <Label htmlFor="switch-notifications">Notifications</Label>
        </div>
        <p className="text-xs text-muted-foreground">
          airplane → {String(airplane)} · notifications →{" "}
          {String(notifications)}
        </p>
      </TestSection>

      <TestSection title="Disabled">
        <div className="flex items-center gap-2">
          <Switch id="switch-disabled" checked disabled />
          <Label htmlFor="switch-disabled" className="text-muted-foreground">
            Disabled (on)
          </Label>
        </div>
      </TestSection>
    </div>
  )
}