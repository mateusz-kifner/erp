import { IconPlus } from "@tabler/icons-react"

import {
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestCard() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Header / content / footer — with action">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Create project</CardTitle>
            <CardDescription>
              Deploy your new project in one-click.
            </CardDescription>
            <CardAction>
              <Button variant="ghost" size="icon" aria-label="Add">
                <IconPlus />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              An example card built from the package&apos;s compound parts —
              title, description, action slot, content and footer.
            </p>
          </CardContent>
          <CardFooter className="justify-between">
            <p className="text-xs text-muted-foreground">
              CardAction / CardFooter slots
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" type="button">
                Cancel
              </Button>
              <Button size="sm" type="button">
                Import
              </Button>
            </div>
          </CardFooter>
        </Card>
      </TestSection>
    </div>
  )
}