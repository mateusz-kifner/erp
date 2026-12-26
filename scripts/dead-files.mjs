#!/usr/bin/env node
/**
 * dead-files.mjs — rerunnable proof that a .ts/.tsx file has zero
 * import references in its tree (TODO PC31 cleanup lever).
 *
 * Usage: node scripts/dead-files.mjs <treeDir> [<treeDir> ...]
 *   e.g. node scripts/dead-files.mjs apps/web/src src
 *
 * Method (conservative on purpose — a false "ALIVE" is acceptable, a
 * false "DEAD" breaks the build and the gates catch it):
 *
 *   A candidate file F (basename B, extension stripped) is UNREFERENCED
 *   when:
 *     - F is not a filesystem route (apps/web src/routes/**, legacy
 *       src/pages/** — those are entry points registered by the
 *       framework, not provable via import grep), and
 *     - no other file in the search scope contains B at a word boundary
 *       inside a quoted string. Imports, exports-from, requires and
 *       dynamic imports all put the module path in a string literal;
 *       bare-word mentions (local interfaces, type names that collide)
 *       do not count, and comments are stripped first so a commented-out
 *       import does not masquerade as a reference.
 *
 *   Search scope per tree = every file under the tree dir + the flat
 *   config files of the tree's package root (vite/vitest/tsconfig/
 *   package.json/eslint etc.), because test setups and framework
 *   entries are wired from configs, not imported by code. Generated
 *   routeTree.gen.ts is excluded (it self-registers every route).
 *
 *   Filesystem routes are classified separately: API routes (under
 *   routes/api or pages/api) get an informational URL-reference check
 *   (a dead API route is one no in-repo code links to — external
 *   callers are a manual judgement); UI routes are entry points kept
 *   by policy.
 *
 * Dead clusters: if the only importer of B is itself unreferenced,
 * re-run after deleting the first ring — the script is safe to rerun.
 *
 * Exit code: 0 when no unreferenced candidates, 1 when any found.
 */

import { readdirSync, readFileSync } from "node:fs"
import { join, basename, dirname, relative } from "node:path"

const TREES = process.argv.slice(2)
if (TREES.length === 0) {
  console.error("usage: node scripts/dead-files.mjs <treeDir> [...]")
  process.exit(1)
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".next", "build", "coverage"])
const CANDIDATE_RE = /\.[cm]?tsx?$/
const CODE_OR_CONFIG_RE = /\.[cm]?[jt]sx?$|\.json$|\.mjs$|\.cjs$/

/**
 * @param {string} dir
 * @param {string[]} [out]
 * @returns {string[]}
 */
function walk(dir, out = []) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (CODE_OR_CONFIG_RE.test(e.name)) out.push(p)
  }
  return out
}

// Flat config files of a tree's package root (treeDir = <root>/src).
/**
 * @param {string} treeDir
 * @returns {string[]}
 */
function rootConfigs(treeDir) {
  const root = dirname(treeDir)
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter(
        (e) =>
          e.isFile() &&
          CODE_OR_CONFIG_RE.test(e.name) &&
          e.name !== "package-lock.json" &&
          e.name !== "pnpm-lock.yaml",
      )
      .map((e) => join(root, e.name))
  } catch {
    return []
  }
}

/** @param {string} s @returns {string} */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
// Word boundary treating $ and _ as word chars (route params start with $).
/** @param {string} s @returns {string} */
const boundary = (s) => `(?<![\\w$])${escapeRe(s)}(?![\\w$])`

/** Replace comments with spaces, keeping string literals intact, so a
 *  commented-out import does not masquerade as a reference. Template
 *  interpolations are treated as opaque string content (conservative:
 *  anything inside still counts as "in a string"). Regex literals are
 *  not distinguished from division — a // inside a regex literal would
 *  eat the rest of its line; residual risk is caught by the gates.
 * @param {string} text
 * @returns {string}
 */
function stripComments(text) {
  let out = ""
  let i = 0
  let state = "code" // code | sq | dq | tpl | line | block
  const n = text.length
  while (i < n) {
    const c = text[i]
    const d = text[i + 1]
    if (state === "code") {
      if (c === "'") {
        state = "sq"
      } else if (c === '"') {
        state = "dq"
      } else if (c === "`") {
        state = "tpl"
      } else if (c === "/" && d === "/") {
        state = "line"
        out += "  "
        i += 2
        continue
      } else if (c === "/" && d === "*") {
        state = "block"
        out += "  "
        i += 2
        continue
      }
      out += c
      i++
      continue
    }
    if (state === "line") {
      if (c === "\n") {
        state = "code"
        out += c
      } else {
        out += " "
      }
      i++
      continue
    }
    if (state === "block") {
      if (c === "*" && d === "/") {
        state = "code"
        out += "  "
        i += 2
        continue
      }
      out += c === "\n" ? "\n" : " "
      i++
      continue
    }
    // inside a string literal
    if (c === "\\") {
      out += c + (text[i + 1] ?? "")
      i += 2
      continue
    }
    if (
      (state === "sq" && c === "'") ||
      (state === "dq" && c === '"') ||
      (state === "tpl" && c === "`")
    ) {
      state = "code"
    }
    out += c
    i++
  }
  return out
}

/** True when the line contains a match of re inside a quoted string.
 *  Input must be comment-stripped; a match counts when the text before
 *  it contains an unmatched quote opener.
 * @param {string} line
 * @param {RegExp} re
 * @returns {boolean}
 */
function referencedInLine(line, re) {
  let m
  const scan = new RegExp(re.source, "g")
  while ((m = scan.exec(line)) !== null) {
    const before = line.slice(0, m.index)
    let q = null
    for (let i = 0; i < before.length; i++) {
      const ch = before[i]
      if (q) {
        if (ch === "\\") i++
        else if (ch === q) q = null
        continue
      }
      if (ch === "'" || ch === '"' || ch === "`") q = ch
    }
    if (q !== null) return true // match sits inside an open string
  }
  return false
}

/**
 * @param {string} _treeDir
 * @param {string} rel
 * @returns {boolean}
 */
function isRouteFile(_treeDir, rel) {
  return rel.startsWith("routes" + "/") || rel.startsWith("pages" + "/")
}

/**
 * @param {string} rel
 * @returns {boolean}
 */
function isApiRoute(rel) {
  return rel.startsWith("routes/api/") || rel.startsWith("pages/api/")
}

// Route path -> regex matching the URL shape. TanStack $param and
// Next [param] both become one-segment wildcards; .tsx/.ts extension
// and any (…)/[…] decoration are stripped from the literal segments.
/**
 * @param {string} rel
 * @returns {RegExp}
 */
function urlReFromRouteFile(rel) {
  // Strip the filesystem-routing prefix (routes/ or pages/) and the
  // extension; the remainder is the URL path shape.
  const noExt = rel.replace(/\.[cm]?tsx?$/, "").replace(/^(routes|pages)\//, "")
  const parts = noExt
    .split("/")
    .map((p) => {
      const clean = p.replace(/\(.*\)$/, "").replace(/^\[(.*)\]$/, "$1")
      if (clean.startsWith("$") || /^\[.*\]$/.test(p)) return "[^/\"'`]+"
      return escapeRe(clean)
    })
    .filter((p) => p !== "")
  return new RegExp("(/|^)" + parts.join("/") + "(?![\\w$])")
}

let foundDead = false

for (const tree of TREES) {
  const treeFiles = walk(tree)
  const scope = [...treeFiles, ...rootConfigs(tree)]
  const candidates = []
  const routes = []

  for (const f of treeFiles) {
    if (!CANDIDATE_RE.test(f)) continue
    const rel = relative(tree, f)
    if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(f)) continue // tests: runner-referenced
    if (/\.gen\.[cm]?tsx?$/.test(f)) continue // generated
    if (isRouteFile(tree, rel)) routes.push({ f, rel })
    else candidates.push({ f, rel })
  }

  // Preload scope contents once, comments stripped.
  const contents = new Map()
  for (const f of scope) {
    try {
      contents.set(f, stripComments(readFileSync(f, "utf8")))
    } catch {
      contents.set(f, "")
    }
  }

  const dead = []
  for (const { f, rel } of candidates) {
    const b = basename(f).replace(CANDIDATE_RE, "")
    const re = new RegExp(boundary(b))
    let refs = 0
    for (const [other, text] of contents) {
      if (other === f) continue
      if (/routeTree\.gen\.[cm]?tsx?$/.test(other)) continue
      if (!text.includes(b)) continue // cheap prefilter
      for (const line of text.split("\n")) {
        if (!line.includes(b)) continue
        if (referencedInLine(line, re)) {
          refs++
          break
        }
      }
      if (refs > 0) break
    }
    if (refs === 0) dead.push(rel)
  }

  const apiNoUrl = []
  for (const { f, rel } of routes) {
    if (!isApiRoute(rel)) continue
    const re = urlReFromRouteFile(rel)
    let hits = 0
    for (const [other, text] of contents) {
      if (other === f) continue
      if (/routeTree\.gen\.[cm]?tsx?$/.test(other)) continue
      if (re.test(text)) {
        hits++
        break
      }
    }
    if (hits === 0) apiNoUrl.push(rel)
  }

  console.log(`\n=== tree: ${tree} ===`)
  console.log(
    `candidates: ${candidates.length}  filesystem routes: ${routes.length} (kept by policy: entry points)`,
  )
  if (dead.length === 0) {
    console.log("UNREFERENCED files: none")
  } else {
    foundDead = true
    console.log(`UNREFERENCED files (${dead.length}) — adjudicate before deleting:`)
    for (const d of dead.sort()) console.log(`  ${d}`)
  }
  if (apiNoUrl.length > 0) {
    console.log(`API routes with no in-repo URL reference (${apiNoUrl.length}) — manual judgement:`)
    for (const d of apiNoUrl.sort()) console.log(`  ${d}`)
  }
}

process.exit(foundDead ? 1 : 0)