/**
 * Ported from the legacy `src/utils/HTTPError.ts` — stage F: the app-level
 * error surfaces (`_error.tsx` / `404.tsx` / `500.tsx`) need
 * `toHTTPErrorName`.
 *
 * Port decisions (recorded):
 *
 * - The legacy module imported `STATUS_CODES` from node's `http` — that
 *   module is NOT available in the client bundle (TanStack Start renders
 *   the error pages in the browser), so the table is carried as a static
 *   map instead. Values are verbatim node `http.STATUS_CODES`.
 * - The legacy `HTTPError` class is NOT ported: no ported page or route
 *   consumes it yet (the server routes throw their own error shapes —
 *   stage E's `UploadError` precedent). It comes back with the first
 *   consumer. Recorded deviation.
 * - `toHTTPErrorName` itself is verbatim (lodash `startCase`/`toLower`
 *   are already app dependencies — CustomerList and friends import the
 *   same package).
 */
import _ from "lodash"

// Verbatim node `http.STATUS_CODES` (generated from the node 22 http
// module — see the stage report).
const STATUS_CODES: Record<number, string> = {
  100: "Continue",
  101: "Switching Protocols",
  102: "Processing",
  103: "Early Hints",
  200: "OK",
  201: "Created",
  202: "Accepted",
  203: "Non-Authoritative Information",
  204: "No Content",
  205: "Reset Content",
  206: "Partial Content",
  207: "Multi-Status",
  208: "Already Reported",
  226: "IM Used",
  300: "Multiple Choices",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  304: "Not Modified",
  305: "Use Proxy",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  407: "Proxy Authentication Required",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  411: "Length Required",
  412: "Precondition Failed",
  413: "Payload Too Large",
  414: "URI Too Long",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  417: "Expectation Failed",
  418: "I'm a Teapot",
  421: "Misdirected Request",
  422: "Unprocessable Entity",
  423: "Locked",
  424: "Failed Dependency",
  425: "Too Early",
  426: "Upgrade Required",
  428: "Precondition Required",
  429: "Too Many Requests",
  431: "Request Header Fields Too Large",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  505: "HTTP Version Not Supported",
  506: "Variant Also Negotiates",
  507: "Insufficient Storage",
  508: "Loop Detected",
  509: "Bandwidth Limit Exceeded",
  510: "Not Extended",
  511: "Network Authentication Required",
}

/**
 * Converts an HTTP status code to an Error `name`.
 * Ex:
 *   302 => "Found"
 *   404 => "NotFoundError"
 *   500 => "InternalServerError"
 */
export function toHTTPErrorName(code: number): string {
  // Recorded deviation: the legacy indexed node's `STATUS_CODES[code]`
  // (a `Record<string, string>` there, so an unmapped code yielded
  // undefined and `.replace` threw at runtime). The static map is typed
  // `Record<number, string>`, so the cast keeps the SAME runtime
  // semantics (undefined for unmapped codes) while satisfying the
  // type-checker.
  const status = STATUS_CODES[code] as string
  const suffix =
    ((code / 100) | 0) === 4 || ((code / 100) | 0) === 5 ? " error" : ""
  return _.startCase(
    _.toLower(String(status).replace(/error$/i, "") + suffix),
  )
}
