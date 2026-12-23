// Behavior tests for the Table compound: the scrollable container wraps a
// native table, every part carries its slot, and the semantic roles
// (columnheader/row/cell/caption) come through natively.

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";

afterEach(cleanup);

function renderTable() {
  render(
    <Table>
      <TableCaption>Inventory levels</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Product</TableHead>
          <TableHead>Count</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>Widget</TableCell>
          <TableCell>3</TableCell>
        </TableRow>
        <TableRow data-state="selected">
          <TableCell>Gadget</TableCell>
          <TableCell>7</TableCell>
        </TableRow>
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell>10</TableCell>
        </TableRow>
      </TableFooter>
    </Table>,
  );
}

describe("Table", () => {
  it("wraps the table in a scrollable container with every slot", () => {
    renderTable();
    const container = document.querySelector('[data-slot="table-container"]');
    expect(container).toBeTruthy();
    const table = document.querySelector('[data-slot="table"]');
    expect(table?.tagName).toBe("TABLE");
    expect(container?.contains(table)).toBe(true);

    for (const slot of [
      "table-caption",
      "table-header",
      "table-body",
      "table-footer",
      "table-row",
      "table-head",
      "table-cell",
    ]) {
      expect(document.querySelector(`[data-slot="${slot}"]`)).toBeTruthy();
    }
  });

  it("exposes the native table semantics", () => {
    renderTable();
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getAllByRole("columnheader").length).toBe(2);
    expect(screen.getAllByRole("row").length).toBe(4);
    expect(screen.getAllByRole("cell").length).toBe(6);
    expect(screen.getByRole("caption")?.textContent).toBe(
      "Inventory levels",
    );
  });

  it("row content resolves through the row (within)", () => {
    renderTable();
    const rows = screen.getAllByRole("row");
    const widgetRow = rows[1] as HTMLElement;
    expect(within(widgetRow).getByRole("cell", { name: "Widget" })).toBeTruthy();
    expect(within(widgetRow).getByRole("cell", { name: "3" })).toBeTruthy();
  });

  it("data-state passes through for selected-row styling", () => {
    renderTable();
    const selected = document.querySelector('[data-slot="table-row"][data-state="selected"]');
    expect(selected).toBeTruthy();
    expect(selected?.textContent).toContain("Gadget");
  });

  it("merges a custom className onto the table", () => {
    render(
      <Table className="custom-table">
        <TableBody>
          <TableRow>
            <TableCell>x</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    const table = document.querySelector('[data-slot="table"]') as HTMLElement;
    expect(table.className).toContain("custom-table");
    expect(table.className).toContain("w-full");
  });
});
