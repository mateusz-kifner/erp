// @bluevoid/file — uploaded files.
//
// Owns the files table (ported from the legacy app's Drizzle schema),
// the tRPC router + service (legacy src/server/api/file/*) and the
// multipart upload pipeline (legacy src/pages/api/upload.ts — formidable
// parsing + image-size dimensions; ported in step 2 stage E). The public
// file URLs (`baseUrl`) are consumed by the order/email services and the
// FileListItem/EditableFiles UI in apps/web.
//
// NOTE: everything except ./schema and the validator TYPES is
// server-only (formidable/image-size/node builtins must not reach the
// browser). Client code must use `import type` for the types — the
// ported UI already does.
export * from "./schema";
export * from "./validator";
export { baseUrl } from "./config";
export { fileRouter } from "./router";
export { default as fileService } from "./service";
export {
  uploadDir,
  ensureUploadsDir,
  uploadFiles,
  UploadError,
} from "./upload";
export type { FormidableRequest } from "./upload";