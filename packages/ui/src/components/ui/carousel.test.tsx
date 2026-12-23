// Behavior tests for the Carousel (embla-carousel behind the shadcn
// wrapper). The observable contract: the root is a role=region carousel,
// each slide is a role=group with aria-roledescription="slide", the
// Previous/Next buttons carry their sr-only names and wire to the embla
// api handed to `setApi`, and arrow keys on the region drive the scroll.
//
// jsdom note: embla computes scrollability from layout measurements; with
// zero-size boxes it reports no scrollable slides, so both nav buttons
// start disabled and scrollNext cannot move a snap — asserted as-is (the
// disabled state is the jsdom outcome, not a component defect).

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  it("renders a carousel region with slide groups", () => {
    renderCarousel();
    const region = document.querySelector('[data-slot="carousel"]');
    expect(region).toBeTruthy();
    expect(region?.getAttribute("role")).toBe("region");
    expect(region?.getAttribute("aria-roledescription")).toBe("carousel");

    const slides = document.querySelectorAll('[data-slot="carousel-item"]');
    expect(slides.length).toBe(3);
    for (const slide of slides) {
      expect(slide.getAttribute("role")).toBe("group");
      expect(slide.getAttribute("aria-roledescription")).toBe("slide");
    }
    expect(screen.getByText("slide 1")).toBeTruthy();
    expect(screen.getByText("slide 3")).toBeTruthy();
  });

  it("the nav buttons carry their sr-only names and the carousel slots", () => {
    renderCarousel();
    const previous = screen.getByRole("button", { name: /Previous slide/ });
    const next = screen.getByRole("button", { name: /Next slide/ });
    expect(previous.getAttribute("data-slot")).toBe("carousel-previous");
    expect(next.getAttribute("data-slot")).toBe("carousel-next");
  });

  it("both nav buttons start disabled: embla measures zero-size slides in jsdom (no scrollable snaps)", () => {
    renderCarousel();
    expect(
      (screen.getByRole("button", { name: /Previous slide/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: /Next slide/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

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

  it("clicking a disabled nav button is inert", () => {
    renderCarousel();
    const next = screen.getByRole("button", {
      name: /Next slide/,
    }) as HTMLButtonElement;
    expect(() => fireEvent.click(next)).not.toThrow();
  });

  it("orientation switches the layout classes (horizontal row vs vertical column)", () => {
    const { unmount } = render(
      <Carousel>
        <CarouselContent>
          <CarouselItem>a</CarouselItem>
        </CarouselContent>
      </Carousel>,
    );
    // horizontal (default): the content flex row carries the gutter class
    const horizontalContent = document.querySelector(
      '[data-slot="carousel-content"] > div',
    ) as HTMLElement;
    expect(horizontalContent.className).toContain("-ml-4");
    expect(horizontalContent.className).not.toContain("flex-col");
    const horizontalItem = document.querySelector(
      '[data-slot="carousel-item"]',
    ) as HTMLElement;
    expect(horizontalItem.className).toContain("pl-4");
    unmount();

    render(
      <Carousel orientation="vertical">
        <CarouselContent>
          <CarouselItem>a</CarouselItem>
        </CarouselContent>
      </Carousel>,
    );
    const verticalContent = document.querySelector(
      '[data-slot="carousel-content"] > div',
    ) as HTMLElement;
    expect(verticalContent.className).toContain("flex-col");
    expect(verticalContent.className).toContain("-mt-4");
    const verticalItem = document.querySelector(
      '[data-slot="carousel-item"]',
    ) as HTMLElement;
    expect(verticalItem.className).toContain("pt-4");
  });
});
