import { useState } from "react"
import { useForm } from "react-hook-form"

import {
  Button,
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

interface ProfileForm {
  username: string
  email: string
  role: string
}

export default function TestForm() {
  const [submitted, setSubmitted] = useState<string | null>(null)
  const form = useForm<ProfileForm>({
    defaultValues: { username: "bluevoid", email: "", role: "member" },
  })

  function onSubmit(data: ProfileForm) {
    setSubmitted(JSON.stringify(data))
  }

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="react-hook-form — validation messages on submit">
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="w-full max-w-sm space-y-6"
          >
            <FormField
              control={form.control}
              name="username"
              rules={{
                required: "Username is required",
                minLength: { value: 3, message: "At least 3 characters" },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Username</FormLabel>
                  <FormControl>
                    <Input placeholder="bluevoid" {...field} />
                  </FormControl>
                  <FormDescription>
                    Your public display name.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              rules={{
                required: "Email is required",
                pattern: {
                  value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                  message: "Enter a valid email",
                },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      placeholder="me@bluevoid.example"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="role"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Role</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Pick a role" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="owner">Owner</SelectItem>
                      <SelectItem value="member">Member</SelectItem>
                      <SelectItem value="guest">Guest</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit">Submit</Button>
          </form>
        </Form>
        <p className="text-xs text-muted-foreground">
          onSubmit → {submitted ?? "not submitted yet"}
        </p>
      </TestSection>
    </div>
  )
}