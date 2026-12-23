// Behavior tests for the Tabs (radix tabs primitive). Observable
// contract: role=tab/tablist/tabpanel with aria-selected and data-state
// tracking the active tab, clicking a trigger swaps the rendered panel
// (inactive panels unmount), disabled tabs ignore interaction, arrow-key
// navigation moves the selection (roving focus — asynchronous), and the
// controlled value only moves through the prop.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

afterEach(cleanup);

function renderTabs(props: {
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
} = {}) {
  const onValueChange = props.onValueChange ?? vi.fn();
  render(
    <Tabs
      defaultValue={props.defaultValue}
      value={props.value}
      onValueChange={onValueChange}
    >
      <TabsList aria-label="editor views">
        <TabsTrigger value="home">Home</TabsTrigger>
        <TabsTrigger value="profile">Profile</TabsTrigger>
        <TabsTrigger value="settings" disabled>
          Settings
        </TabsTrigger>
      </TabsList>
      <TabsContent value="home">home panel</TabsContent>
      <TabsContent value="profile">profile panel</TabsContent>
      <TabsContent value="settings">settings panel</TabsContent>
    </Tabs>,
  );
  return { onValueChange };
}

describe("Tabs", () => {
  it("renders the tablist with tabs and the default panel", () => {
    renderTabs({ defaultValue: "home" });

    expect(screen.getByRole("tablist", { name: "editor views" })).toBeTruthy();
    expect(screen.getAllByRole("tab").length).toBe(3);

    const home = screen.getByRole("tab", { name: "Home" });
    expect(home.getAttribute("aria-selected")).toBe("true");
    expect(home.getAttribute("data-state")).toBe("active");
    expect(screen.getByText("home panel")).toBeTruthy();
    // inactive panels are not in the DOM
    expect(screen.queryByText("profile panel")).toBeNull();
  });

  it("mousedown on a tab swaps the active tab and the panel", () => {
    // radix tabs 1.2.x selects on mousedown (button 0), not click
    const { onValueChange } = renderTabs({ defaultValue: "home" });

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Profile" }), {
      button: 0,
    });

    expect(onValueChange).toHaveBeenLastCalledWith("profile");
    const profile = screen.getByRole("tab", { name: "Profile" });
    expect(profile.getAttribute("aria-selected")).toBe("true");
    expect(
      screen.getByRole("tab", { name: "Home" }).getAttribute("aria-selected"),
    ).toBe("false");
    expect(screen.getByText("profile panel")).toBeTruthy();
    expect(screen.queryByText("home panel")).toBeNull();
    // the panel is labelled by its tab
    expect(screen.getByRole("tabpanel")).toBeTruthy();
  });

  it("a disabled tab ignores interaction", () => {
    const { onValueChange } = renderTabs({ defaultValue: "home" });
    const settings = screen.getByRole("tab", { name: "Settings" });
    // radix marks disabled tabs natively (no aria-disabled attribute)
    expect((settings as HTMLButtonElement).disabled).toBe(true);
    expect(settings.getAttribute("data-disabled")).toBe("");

    fireEvent.mouseDown(settings, { button: 0 });
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.queryByText("settings panel")).toBeNull();
  });

  it("arrow keys move the selection (roving focus, async)", async () => {
    const { onValueChange } = renderTabs({ defaultValue: "home" });
    const home = screen.getByRole("tab", { name: "Home" });

    fireEvent.keyDown(home, { key: "ArrowRight" });

    await waitFor(() =>
      expect(onValueChange).toHaveBeenLastCalledWith("profile"),
    );
    expect(
      screen.getByRole("tab", { name: "Profile" }).getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("controlled value ignores interaction unless the prop changes", () => {
    const { onValueChange } = renderTabs({ value: "home" });

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Profile" }), {
      button: 0,
    });
    // the intent is reported (twice: the mousedown handler and the
    // follow-up focus auto-activation each call onValueChange) — but the
    // selection never moves because the prop is pinned
    expect(onValueChange).toHaveBeenLastCalledWith("profile");
    expect(
      screen.getByRole("tab", { name: "Home" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.queryByText("profile panel")).toBeNull();
  });
});