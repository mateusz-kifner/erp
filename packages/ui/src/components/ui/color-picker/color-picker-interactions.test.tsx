// Interaction tests for the ColorPicker's drag surfaces: ColorArea,
// HueSlider and AlphaSlider.
//
// All three are driven by @mantine/hooks' useMove, which binds `mousedown`
// on the node and `mousemove`/`mouseup` on the document, converting client
// coordinates to 0..1 ratios against the node's bounding rect. jsdom lays
// everything out at 0x0, so each test pins the element's
// getBoundingClientRect to the component's real design size (ColorArea
// 200x200, sliders 360x28) and then scrubs with mouse events — exactly the
// gestures a user performs. useMove defers the callback through
// requestAnimationFrame, so assertions about onChange go through waitFor.

import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import AlphaSlider from "./alpha-slider";
import ColorArea from "./color-area";
import HueSlider from "./hue-slider";

afterEach(cleanup);

const RED = { h: 0, s: 1, v: 1, a: 1 } as const;

/** Pin an element's bounding rect so useMove's ratio math has real geometry. */
function stubRect(el: Element, width: number, height: number): void {
  el.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe("ColorArea", () => {
  it("places its thumb at the saturation/value position of the value", () => {
    const { container } = render(<ColorArea value={{ h: 0.5, s: 0.25, v: 0.75, a: 1 }} />);
    // thumb: left = s * 200, top = 200 - v * 200
    const thumb = container.querySelector('[role="presentation"]:last-child') as HTMLElement;
    expect(thumb.style.left).toBe("50px");
    expect(thumb.style.top).toBe("50px");
  });

  it("scrubbing calls onChange with ratio s/v derived from the pointer", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <ColorArea value={RED} onChange={onChange} />,
    );
    const area = container.firstElementChild as HTMLElement;
    stubRect(area, 200, 200);

    fireEvent.mouseDown(area, { clientX: 100, clientY: 50 });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    // x=100/200 -> s=0.5 ; y=50/200 -> v=1-0.25=0.75 ; hue/alpha kept
    expect(onChange).toHaveBeenLastCalledWith({ h: 0, s: 0.5, v: 0.75, a: 1 });

    // continue dragging on the document
    fireEvent.mouseMove(document, { clientX: 150, clientY: 150 });
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ h: 0, s: 0.75, v: 0.25, a: 1 }),
    );

    fireEvent.mouseUp(document);
    // after release, further moves no longer scrub
    const callsAfterRelease = onChange.mock.calls.length;
    fireEvent.mouseMove(document, { clientX: 10, clientY: 10 });
    await waitFor(() => expect(onChange.mock.calls.length).toBe(callsAfterRelease));
  });

  it("reports activation while scrubbing and deactivation after release", async () => {
    const onActive = vi.fn();
    const { container } = render(<ColorArea value={RED} onActive={onActive} />);
    const area = container.firstElementChild as HTMLElement;
    stubRect(area, 200, 200);

    expect(onActive).toHaveBeenLastCalledWith(false);
    fireEvent.mouseDown(area, { clientX: 50, clientY: 50 });
    await waitFor(() => expect(onActive).toHaveBeenLastCalledWith(true));
    fireEvent.mouseUp(document);
    await waitFor(() => expect(onActive).toHaveBeenLastCalledWith(false));
  });

  it("disabled: renders greyed and never scrubs", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <ColorArea value={RED} disabled onChange={onChange} />,
    );
    const area = container.firstElementChild as HTMLElement;
    stubRect(area, 200, 200);
    expect(area.style.opacity).toBe("0.3");

    fireEvent.mouseDown(area, { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 120, clientY: 120 });
    fireEvent.mouseUp(document);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("HueSlider", () => {
  it("places its thumb at hue * track width", () => {
    const { container } = render(<HueSlider value={{ h: 0.5, s: 1, v: 1, a: 1 }} onChange={() => {}} />);
    // the thumb is the absolutely-positioned circle inside the track
    const thumb = container.querySelector('[style*="left"]') as HTMLElement;
    expect(thumb.style.left).toBe("180px"); // 0.5 * 360
  });

  it("scrubbing calls onChange with h = pointer ratio over the 360px track", async () => {
    const onChange = vi.fn();
    const { container } = render(<HueSlider value={RED} onChange={onChange} />);
    const track = container.firstElementChild as HTMLElement;
    stubRect(track, 360, 28);

    fireEvent.mouseDown(track, { clientX: 90, clientY: 14 });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange).toHaveBeenLastCalledWith({ h: 0.25, s: 1, v: 1, a: 1 });

    fireEvent.mouseMove(document, { clientX: 270, clientY: 14 });
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ h: 0.75, s: 1, v: 1, a: 1 }),
    );
    fireEvent.mouseUp(document);
  });

  it("disabled never scrubs", async () => {
    const onChange = vi.fn();
    const { container } = render(<HueSlider value={RED} disabled onChange={onChange} />);
    const track = container.firstElementChild as HTMLElement;
    stubRect(track, 360, 28);

    fireEvent.mouseDown(track, { clientX: 180, clientY: 14 });
    fireEvent.mouseUp(document);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("AlphaSlider", () => {
  it("scrubbing calls onChange with a = pointer ratio over the 360px track", async () => {
    const onChange = vi.fn();
    const { container } = render(<AlphaSlider value={RED} onChange={onChange} />);
    const track = container.firstElementChild as HTMLElement;
    stubRect(track, 360, 28);

    fireEvent.mouseDown(track, { clientX: 90, clientY: 14 });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    // only alpha changes; hue/sat/val kept from the value prop
    expect(onChange).toHaveBeenLastCalledWith({ h: 0, s: 1, v: 1, a: 0.25 });
    fireEvent.mouseUp(document);
  });

  it("disabled never scrubs", async () => {
    const onChange = vi.fn();
    const { container } = render(<AlphaSlider value={RED} disabled onChange={onChange} />);
    const track = container.firstElementChild as HTMLElement;
    stubRect(track, 360, 28);

    fireEvent.mouseDown(track, { clientX: 180, clientY: 14 });
    fireEvent.mouseUp(document);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("thumb reflects the current alpha position", () => {
    const { container } = render(
      <AlphaSlider value={{ h: 0, s: 1, v: 1, a: 0.5 }} onChange={() => {}} />,
    );
    const thumbs = container.querySelectorAll('[style*="left"]');
    const thumb = thumbs[thumbs.length - 1] as HTMLElement;
    expect(thumb.style.left).toBe("180px"); // 0.5 * 360
  });
});
