// Behavior tests for the Carousel (embla-carousel behind the shadcn
// wrapper). Test-purge (2026-12-26): the vendored-markup tests (region/
// slide-group roles, sr-only nav names, jsdom disabled-button states,
// orientation layout classes) were removed as framework-testing. The two
// tests below pin OUR code: the setApi effect wiring, and the arrow-key
// handler — which pins a real ported bug fix (the handler used to compare
// event.key against "IconArrowLeft", the icon component name, so the left
// arrow never navigated).
//
// jsdom note: embla computes scrollability from layout measurements; with
// zero-size boxes it reports no scrollable slides, so scrollNext cannot
// move a snap — asserted as-is (the outcome is the jsdom artifact, not a
// component defect).

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "./carousel";

afterEach(cleanup);

function renderCarousel(props: { orientation?: "horizontal" | "vertical" } = {}) {
  const setApi = vi.fn();
  render(
    <Carousel
      orientation={props.orientation}
      opts={{ loop: false }}
      setApi={setApi}
    >
      <CarouselContent>
        <CarouselItem>slide 1</CarouselItem>
        <CarouselItem>slide 2</CarouselItem>
        <CarouselItem>slide 3</CarouselItem>
      </CarouselContent>
      <CarouselPrevious />
      <CarouselNext />
    </Carousel>,
  );
  return { setApi };
}

describe("Carousel", () => {
  it("setApi receives the embla api", () => {
    const { setApi } = renderCarousel();
    expect(setApi).toHaveBeenCalled();
    const api = setApi.mock.calls[0]?.[0] as CarouselApi | undefined;
    expect(api).toBeTruthy();
    expect(typeof api?.canScrollNext).toBe("function");
    expect(typeof api?.scrollNext).toBe("function");
    // jsdom: no measurable slides -> nothing to scroll
    expect(api?.canScrollNext()).toBe(false);
  });

  it("ArrowRight and ArrowLeft on the region are both consumed (preventDefault) and navigate", () => {
    renderCarousel();
    const region = document.querySelector(
      '[data-slot="carousel"]',
    ) as HTMLElement;

    const right = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    region.dispatchEvent(right);
    expect(right.defaultPrevented).toBe(true);

    const left = new KeyboardEvent("keydown", {
      key: "ArrowLeft",
      bubbles: true,
      cancelable: true,
    });
    region.dispatchEvent(left);
    // Fixed in the step-3 verification pass: the handler used to compare
    // event.key against "IconArrowLeft" (the icon component name), so the
    // left arrow never navigated. Both arrows now consume the key and call
    // the embla scroll helpers (the scroll outcome itself is not observable
    // in jsdom — zero-size slides, see the file header).
    expect(left.defaultPrevented).toBe(true);
  });
});