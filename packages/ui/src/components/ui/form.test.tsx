// Behavior tests for the Form kit (react-hook-form glue: Form/FormField/
// FormItem/FormLabel/FormControl/FormDescription/FormMessage). The
// observable contract is the a11y wiring react-hook-form users rely on:
// label htmlFor -> control id, aria-describedby -> description/message
// ids, aria-invalid + label data-error flipping when validation fails,
// and the message appearing only after a failed submit.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Input } from "./input";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "./form";

afterEach(cleanup);

type Values = { username: string };

function renderTestForm(onSubmit?: (data: Values) => void) {
  const submitted = onSubmit ?? vi.fn();
  function TestForm() {
    const form = useForm<Values>({ defaultValues: { username: "" } });
    return (
      <Form {...form}>
        <form onSubmit={form.handleSubmit((data) => submitted(data))}>
          <FormField
            control={form.control}
            name="username"
            rules={{ required: "Username is required" }}
            render={({ field }) => (
              <FormItem>
                <FormLabel>Username</FormLabel>
                <FormControl>
                  <Input placeholder="shadcn" {...field} />
                </FormControl>
                <FormDescription>Your public display name.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <button type="submit">Submit</button>
        </form>
      </Form>
    );
  }
  render(<TestForm />);
  return { submitted };
}

describe("Form", () => {
  it("wires the label to the control (htmlFor -> id)", () => {
    renderTestForm();
    const input = screen.getByLabelText("Username");
    // FormControl's Slot composes its own data-slot over the Input's —
    // observable proof the field props flow through the Slot
    expect(input.getAttribute("data-slot")).toBe("form-control");
    expect(input.tagName).toBe("INPUT");
    // FormControl gave the input an id; the label points at it
    expect(input.id).toBeTruthy();
    expect(
      screen.getByText("Username").getAttribute("for"),
    ).toBe(input.id);
  });

  it("points aria-describedby at the description while there is no error", () => {
    renderTestForm();
    const input = screen.getByLabelText("Username");
    const description = screen.getByText("Your public display name.");

    expect(input.getAttribute("aria-describedby")).toBe(description.id);
    expect(input.getAttribute("aria-invalid")).toBe("false");
    expect(screen.getByText("Username").getAttribute("data-error")).toBe("false");
    // no error message rendered yet
    expect(screen.queryByText("Username is required")).toBeNull();
  });

  it("a valid submit delivers the values and shows no message", async () => {
    const { submitted } = renderTestForm();
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "tyfon" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    // react-hook-form resolves handleSubmit asynchronously
    await waitFor(() =>
      expect(submitted).toHaveBeenCalledWith({ username: "tyfon" }),
    );
    expect(screen.queryByText("Username is required")).toBeNull();
  });

  it("a failed submit surfaces the message and flips the error styling", async () => {
    renderTestForm();
    // leave username empty and submit
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    await waitFor(() =>
      expect(screen.getByText("Username is required")).toBeTruthy(),
    );

    const input = screen.getByLabelText("Username");
    const description = screen.getByText("Your public display name.");
    const message = screen.getByText("Username is required");

    // the input is now invalid and described by BOTH description and message
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(
      `${description.id} ${message.id}`,
    );
    // the label turns destructive
    expect(screen.getByText("Username").getAttribute("data-error")).toBe("true");
  });

  it("typing again clears the error state", async () => {
    renderTestForm();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() =>
      expect(screen.getByText("Username is required")).toBeTruthy(),
    );

    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "x" },
    });

    await waitFor(() =>
      expect(screen.queryByText("Username is required")).toBeNull(),
    );
    const input = screen.getByLabelText("Username");
    expect(input.getAttribute("aria-invalid")).toBe("false");
  });
});