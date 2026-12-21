// @bluevoid/file — uploaded files.
//
// Owns the files table (ported from the legacy app's Drizzle schema).
// This stage ports the validator + the public-URL base config the ORDER
// domain needs (orders_to_files relations, FileListItem rendering); the
// upload router/service (formidable/sharp/clamscan) and the file UI land
// in the file-domain stage.
export * from "./schema";
export * from "./validator";
export { baseUrl } from "./config";