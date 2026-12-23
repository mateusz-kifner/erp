// Behavior tests for the Avatar (radix avatar primitive). The observable
// contract: the fallback shows while the image has not loaded, the image
// renders and the fallback disappears once the load succeeds, the
// fallback stays on error, and an explicit delayMs postpones the
// fallback.
//
// jsdom never fires load on a real <img>, and radix's AvatarImage only
// renders the <img> element when the status is Loaded — the status comes
// from a hidden probe `new window.Image()` whose synchronous
// complete/naturalWidth read decides the outcome. So we stub window.Image
// with a FakeImage whose src setter picks the outcome (loaded / error /
// pending), making all three branches reachable. The stub is installed
// per-test and restored in afterEach.

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Avatar, AvatarFallback, AvatarImage } from "./avatar";

const RealImage = window.Image;

type LoadMode = "loaded" | "error" | "pending";
let loadMode: LoadMode = "loaded";

class FakeImage {
  complete = false;
  naturalWidth = 0;
  referrerPolicy = "";
  crossOrigin: string | null = null;

  addEventListener() {}
  removeEventListener() {}

  set src(_value: string) {
    if (loadMode === "loaded") {
      this.complete = true;
      this.naturalWidth = 1; // radix reads -> Loaded
    } else if (loadMode === "error") {
      this.complete = true;
      this.naturalWidth = 0; // radix reads -> Error
    }
    // "pending" leaves complete=false -> radix reads -> Loading
  }
}

beforeEach(() => {
  loadMode = "loaded";
  Object.defineProperty(window, "Image", {
    value: FakeImage,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "Image", {
    value: RealImage,
    configurable: true,
    writable: true,
  });
});

describe("Avatar", () => {
  it("renders the fallback when there is no image", () => {
    render(
      <Avatar>
        <AvatarFallback>BD</AvatarFallback>
      </Avatar>,
    );
    const fallback = screen.getByText("BD");
    expect(fallback.getAttribute("data-slot")).toBe("avatar-fallback");
  });

  it("renders the image and hides the fallback once it loads", () => {
    loadMode = "loaded";
    render(
      <Avatar>
        <AvatarImage src="/avatar.png" alt="user" />
        <AvatarFallback>BD</AvatarFallback>
      </Avatar>,
    );

    const img = screen.getByRole("img", { name: "user" });
    expect(img.getAttribute("data-slot")).toBe("avatar-image");
    expect(img.getAttribute("src")).toBe("/avatar.png");
    // Loaded hides the fallback
    expect(screen.queryByText("BD")).toBeNull();
  });

  it("keeps the fallback when the image errors", () => {
    loadMode = "error";
    render(
      <Avatar>
        <AvatarImage src="/missing.png" alt="user" />
        <AvatarFallback>BD</AvatarFallback>
      </Avatar>,
    );

    // not Loaded: no <img> renders, the fallback stays visible
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("BD")).toBeTruthy();
  });

  it("keeps the fallback while the image is still pending", () => {
    loadMode = "pending";
    render(
      <Avatar>
        <AvatarImage src="/slow.png" alt="user" />
        <AvatarFallback>BD</AvatarFallback>
      </Avatar>,
    );

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("BD")).toBeTruthy();
  });

  it("delayMs postpones the fallback", () => {
    vi.useFakeTimers();
    try {
      render(
        <Avatar>
          <AvatarFallback delayMs={500}>BD</AvatarFallback>
        </Avatar>,
      );
      // not rendered yet
      expect(screen.queryByText("BD")).toBeNull();

      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(screen.getByText("BD")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});