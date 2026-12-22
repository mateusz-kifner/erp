import { IconAlertTriangle } from "@tabler/icons-react"

import { Alert, AlertDescription, AlertTitle } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestAlert() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Default">
        <Alert>
          <AlertTitle>Heads up!</AlertTitle>
          <AlertDescription>
            You can add components to your app using the cli.
          </AlertDescription>
        </Alert>
      </TestSection>

      <TestSection title="Destructive">
        <Alert variant="destructive">
          <IconAlertTriangle />
          <AlertTitle>Unable to process your payment</AlertTitle>
          <AlertDescription>
            Your payment method was rejected. Please verify your billing
            information and try again.
          </AlertDescription>
        </Alert>
      </TestSection>
    </div>
  )
}