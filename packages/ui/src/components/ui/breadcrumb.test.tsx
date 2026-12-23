// Behavior tests for the Breadcrumb compound: the nav landmark, the list
// item structure, the current-page marker (aria-current + aria-disabled
// link role), the decorative separator/ellipsis, and BreadcrumbLink's
// asChild rendering.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "./breadcrumb";

afterEach(cleanup);

function renderBreadcrumb() {
  render(
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="/">Home</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbEllipsis />
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>Current page</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>,
  );
}

describe("Breadcrumb", () => {
  it("renders a labelled nav landmark around the list", () => {
    renderBreadcrumb();
    const nav = screen.getByRole("navigation", { name: "breadcrumb" });
    expect(nav.getAttribute("data-slot")).toBe("breadcrumb");
    expect(nav.querySelector("ol")).toBeTruthy();
    expect(
      document.querySelector('[data-slot="breadcrumb-list"]'),
    ).toBeTruthy();
    expect(
      document.querySelectorAll('[data-slot="breadcrumb-item"]').length,
    ).toBe(3);
  });

  it("links render as anchors and the current page carries aria-current", () => {
    renderBreadcrumb();
    const home = screen.getByRole("link", { name: "Home" });
    expect(home.getAttribute("href")).toBe("/");
    expect(home.getAttribute("data-slot")).toBe("breadcrumb-link");

    const page = screen.getByText("Current page");
    expect(page.getAttribute("data-slot")).toBe("breadcrumb-page");
    expect(page.getAttribute("role")).toBe("link");
    expect(page.getAttribute("aria-current")).toBe("page");
    expect(page.getAttribute("aria-disabled")).toBe("true");
  });

  it("the separator is decorative: presentation role, aria-hidden, default chevron", () => {
    renderBreadcrumb();
    const separators = document.querySelectorAll(
      '[data-slot="breadcrumb-separator"]',
    );
    expect(separators.length).toBe(2);
    for (const separator of separators) {
      expect(separator.getAttribute("role")).toBe("presentation");
      expect(separator.getAttribute("aria-hidden")).toBe("true");
      // the default chevron icon ships inside
      expect(separator.querySelector("svg")).toBeTruthy();
    }
  });

  it("the separator accepts custom children", () => {
    render(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/">Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator>/</BreadcrumbSeparator>
        </BreadcrumbList>
      </Breadcrumb>,
    );
    const separator = document.querySelector(
      '[data-slot="breadcrumb-separator"]',
    );
    expect(separator?.textContent).toBe("/");
    expect(separator?.querySelector("svg")).toBeNull();
  });

  it("the ellipsis is hidden from AT with an sr-only label", () => {
    renderBreadcrumb();
    const ellipsis = document.querySelector(
      '[data-slot="breadcrumb-ellipsis"]',
    );
    expect(ellipsis?.getAttribute("aria-hidden")).toBe("true");
    expect(ellipsis?.textContent).toBe("More");
  });

  it("BreadcrumbLink asChild renders the consumer element", () => {
    render(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <button type="button">home button</button>
            </BreadcrumbLink>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>,
    );
    const home = screen.getByRole("button", { name: "home button" });
    expect(home.getAttribute("data-slot")).toBe("breadcrumb-link");
  });
});
