import { useState } from "react"

import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestTabs() {
  const [tab, setTab] = useState("account")

  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <TestSection title="Controlled — onValueChange tracked below">
        <Tabs value={tab} onValueChange={setTab} className="w-full">
          <TabsList className="w-full">
            <TabsTrigger value="account">Account</TabsTrigger>
            <TabsTrigger value="password">Password</TabsTrigger>
            <TabsTrigger value="disabled" disabled>
              Disabled
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" className="text-sm text-muted-foreground">
            Make changes to your account here.
          </TabsContent>
          <TabsContent value="password" className="text-sm text-muted-foreground">
            Change your password here.
          </TabsContent>
        </Tabs>
        <p className="text-xs text-muted-foreground">value → {tab}</p>
      </TestSection>

      <TestSection title="Uncontrolled — default tab">
        <Tabs defaultValue="first" className="w-full">
          <TabsList className="w-full">
            <TabsTrigger value="first">First</TabsTrigger>
            <TabsTrigger value="second">Second</TabsTrigger>
          </TabsList>
          <TabsContent value="first" className="text-sm text-muted-foreground">
            Content one.
          </TabsContent>
          <TabsContent value="second" className="text-sm text-muted-foreground">
            Content two.
          </TabsContent>
        </Tabs>
      </TestSection>
    </div>
  )
}