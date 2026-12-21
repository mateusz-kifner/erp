// @bluevoid/spreadsheet — order spreadsheets (the task board data).
//
// Owns the spreadsheets table (ported from the legacy app's Drizzle
// schema) plus the tRPC router and service the ORDER page depends on
// (its spreadsheet tabs read/write through it). The standalone
// spreadsheet UI lands in a later step 2 stage.
export * from "./schema";
export * from "./validator";
export { spreadsheetRouter } from "./router";
export { default as spreadsheetService } from "./service";