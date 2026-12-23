# Step 4 — WS design kickoff: live text chat

> **Status:** design complete (docs-only; no code in this stage). 2026-12-23, branch `new_2026`, base HEAD `0e2f73d2`.
> This document closes the TODO box "All WS design deferred to this step's kickoff: scope, transport, topology, handshake — nothing is assumed before then". The two implementation boxes stay open for the stages proposed in §9.
> Every claim below is evidence-backed against the repo at HEAD (file:line cites) or against the installed `@trpc/*` 11.37.2 dist (`apps/web/node_modules/@trpc/...`, cited as `client/` and `server/`).

## 0. Decisions at a glance

| Area | Decision |
|---|---|
| Transport | **SSE subscriptions over the existing `/api/trpc` HTTP endpoint** — tRPC v11.37.2's native SSE support (`httpSubscriptionLink` client + fetch-adapter SSE server). Mutations/queries unchanged (`httpBatchLink`); `splitLink` routes by `op.type`. |
| Topology | **Same process** — the TanStack Start server itself. No second process, no second port, no `PORT+1`. The legacy `prodServer.ts`/`wssDevServer.ts` role is *absorbed*: the old dedicated WS server's job (serving live features) is done by the existing HTTP server, so there is nothing to port and no replacement host to invent. |
| Handshake | **None new.** Same-origin HTTP + cookie session via the already-wired tRPC context (`getSessionFromHeaders`). No WS upgrade, no origin allowlist, no token exchange. |
| Scope v1 | DMs + groups, text messages, persisted paginated history, live push with disconnect-resume, minimal presence (online/offline). Excluded: live notifications feed, typing indicators, read receipts/unread, reactions, edit/delete, attachments, search, push — §3. |
| Ownership | New feature package `features/chat` (`@bluevoid/chat`) owns schema + router (target layout: features own tables/router/UI); chat UI lives in `apps/web` (route + Header + nav), i18n keys in `packages/i18n`. |
| Security | `employeeProcedure` on every chat procedure, `requireEmployee` route gate, membership checks per conversation-scoped op, zod on every input, per-user send rate limiter (`TOO_MANY_REQUESTS`). |

Rejected alternatives (full reasoning in §4): same-process WS via a custom server (blocked by Start's fetch-only server model), separate WS process on `PORT+1` (legacy shape — works, but adds a process/port/handshake surface and a cross-process fan-out problem for zero v1 benefit), raw `ws` without tRPC, polling for chat, `httpBatchStreamLink`.

## 1. Evidence: what exists today

### 1.1 The legacy WS setup (primary input)

- **`src/server/prodServer.ts`** (legacy prod, Next.js 14 custom server): `next()` app + `node:http` server; `new WebSocketServer({ server })` attached to the *same* HTTP server; `applyWSSHandler({ wss, router: appRouter, createContext: createTRPCContextForWSS })`; `SIGTERM → handler.broadcastReconnectNotification()`; a hand-rolled `server.on("upgrade")` hijack (lines 35–39) plus a `server.on` monkey-patch (lines 43–47) to keep Next's own upgrade handler from stealing sockets. Context: `getSession({ req })` (next-auth) from the upgrade request (`src/server/api/trpc.ts:47–56`, with the legacy `// TODO: improve how context is handled in wss` comment).
- **`src/server/wssDevServer.ts`** (legacy dev): standalone `WebSocketServer` on **port 3001** (`PORT+1`), same `applyWSSHandler` wiring, run by the root script `legacy:dev:wss` (`package.json`, `tsx watch`). So the effective legacy port scheme was: dev = separate process on 3001; prod = same-server upgrade hijack, while the *client* pointed at `WSS_URL` or `PORT+1` (`src/utils/trpc.ts:21–24`) — i.e. legacy prod only worked when `WSS_URL` was set to the app itself. A recorded mess; not a pattern to preserve.
- **Legacy client** (`src/utils/trpc.ts`): browser → `wsLink({ client: createWSClient({ url: getWSSUrl() }), transformer: superjson })` as the *only* browser link (all operations, queries included, went over WS); SSR → `httpBatchLink`.
- **Legacy WS consumers — exactly one:** `settings.randomNumber` (`src/server/api/settings/router.ts:72`, an observable emitting `Math.random()` every 500 ms), consumed on the settings page (`src/pages/erp/settings/index.tsx:81`). It was a demo, **dropped in step 2** (recorded in `features/settings/src/index.ts`: "the `randomNumber` WebSocket subscription is out of step-2 scope"). No other subscription or WS consumer exists anywhere in `src/`.
- **Legacy notifications were poll-based** — never WS-fed: the panel polls `session.me` (linked orders), derives "active orders" client-side, plays `/notification.ogg` on a count rise. Carried over verbatim in step 2: `apps/web/src/components/layout/Notifications.tsx:1–9` (header comment) and TODO step 2. Nothing about notifications depends on step 4.
- **Legacy "chat" was a stub:** `src/components/layout/Messages.tsx` — an empty `PopoverContent` behind an `IconMessageCircle2` button, referenced only as a comment `{/* <Messages /> */}` in the legacy Header (line 61), never active, no data layer, no procedures, no tables. The comment was deliberately preserved in the ported Header (`apps/web/src/components/layout/Header.tsx`, header comment: "The legacy `{/* <Messages /> */}` comment (an empty popover stub, never active) is kept as a comment"). **Live chat is greenfield** — there is no legacy behavior to preserve beyond this affordance's intended position in the Header.

Consequence: the only legacy WS *behavior* to honor is the topology shape the TODO box names ("Node http + ws WebSocketServer + tRPC applyWSSHandler on PORT+1"). There are no legacy WS features, clients or protocols to remain compatible with.

### 1.2 The new app's server model — what the replacement target actually is

- **Stack:** TanStack Start 1.170.1 + Vite 8 (`apps/web/package.json`, `apps/web/vite.config.ts` → `tanstackStart()` plugin).
- **Dev:** `vite dev --port 3000` — **Vite owns the HTTP server**; the Start plugin attaches middleware that calls the app's fetch handler. There is no separate Node server process in dev.
- **Build:** `vite build` → `dist/server/server.js` whose default export is `server_default = createServerEntry({ fetch })` — a **fetch-style entry** (`{ fetch(request, opts) → Response }`, verified at the tail of the built bundle). The bundle contains **no `.listen(` call and no HTTP server of its own**; even a *custom* `src/server.ts` entry is fetch-style per TanStack Start's docs ("The Server Entry Point"). Production serving is done by an external adapter (srvx-style fetch→node host) — **no production host exists in this repo**, and deployment is out of scope for all five steps (TODO).
- **The tRPC HTTP surface already exists:** server routes `apps/web/src/routes/api/trpc.ts` and `apps/web/src/routes/api/trpc.$.ts` serve **GET and POST** into `handleTrpcRequest` (`apps/web/src/server/rpc.ts`), which is `fetchRequestHandler({ endpoint: "/api/trpc", req, router: appRouter, createContext: () => ({ session: await getSessionFromHeaders(req.headers) }) })`.
- **Client tRPC:** `apps/web/src/lib/trpc.tsx` — `TrpcProvider` with a single `httpBatchLink({ url: "/api/trpc", transformer: superjson })`; the recorded v11.37 decision lives in its comment: "v11.37: the transformer is a link option, not a client option." Mounted app-wide in `apps/web/src/routes/__root.tsx:71`.

**Consequence (decisive):** Start's fetch entry never receives WebSocket `upgrade` events — a fetch API request in, a Response out; there is no socket to hijack (this matches the ecosystem state: TanStack Start has no built-in WebSocket support; same-process WS would require a Vite plugin hooking `configureServer`'s upgrade for dev **and** a custom Node production host that does not exist and is deployment scope). SSE, by contrast, is just an ordinary HTTP response — it rides the exact path every other request already takes, in dev and prod alike, with zero new infrastructure.

### 1.3 tRPC 11.37.2 capabilities (installed, verified in dist)

Server (`server/dist`):

- The fetch adapter's shared HTTP core (`resolveResponse`) **serves `subscription` procedures as SSE streams** (`text/event-stream`, `sseStreamProducer`) for any adapter built on it, including `fetchRequestHandler`. The only gate is an explicit disable: `if (sseOptions?.enabled === false) → TRPCError("Missing experimental flag \"sseSubscriptions\"")` (`resolveResponse-CrZL1mtN.mjs:2077`).
- **Where SSE is configured:** `const { sse } = config` (`resolveResponse:1975`) — the *router root config*, i.e. `initTRPC.create({ sse })`. `RootConfig.sse?: SSEConfig | ((opts: { path, ctx, meta }) => SSEConfig | undefined)` (`unstable-core-do-not-import-DwDYQwSF.d.mts:669–673`). `SSEConfig = { enabled? (default true), ping?, emitAndEndImmediately?, maxDurationMs?, client? }` (same file, ~613–621); `SSEPingOptions = { enabled (default false), intervalMs (default 1000) }`; `SSEClientOptions = { reconnectAfterInactivityMs? }`; `SSEStreamProducerOptions` also carries `lastEventId` (same file, 478–535).
- **Resumable events:** `tracked(id, data)` wraps an event with an SSE id (`sse` is the deprecated alias; both exported from the `@trpc/server` root — `server/dist/index.d.mts:7`). The HTTP layer **injects the client's `Last-Event-ID` (or `?lastEventId=`) into the subscription's raw input automatically** (`getRequestInfo`, sourcemap-verified: `if (procedure?._def.type === 'subscription') { input = { ...input, lastEventId } }`).
- Subscriptions may return an **observable or an async generator** (the SSE branch accepts both: `resolveResponse:2081–2085`); the stream aborts with `req.signal` when the client disconnects.
- `TRPCError` codes include `TOO_MANY_REQUESTS` (-32029) (`unstable-core...d.mts:148,188`).
- The WS adapter (`applyWSSHandler`, `broadcastReconnectNotification`, `handleKeepAlive`, `CreateWSSContextFnOptions = { req: IncomingMessage, connectionParams }`) **also exists in 11.37.2** (`server/dist/adapters/ws.d.mts`) — available if a future feature ever needs real WS; v1 does not use it.

Client (`client/dist`):

- **`splitLink({ condition, true, false })` exists in v11.37** (`client/dist/splitLink-DWarFGpc.d.mts`; `Operation.type: 'mutation' | 'query' | 'subscription'` — `types-CV1bTx9y.d.mts:166`). (v10 had no splitLink; the legacy app did not use one.)
- **`httpSubscriptionLink({ url, connectionParams?, transformer?, eventSourceOptions?, EventSource?, pathSeparator? })`** — "A terminating link that runs subscriptions over Server-Sent Events" (`client/dist/index.d.mts:340–368`). Uses the browser-native `EventSource` (a ponyfill can be injected via the `EventSource` option); transformer options apply (superjson input is serialized into the `?input=` query, and the server deserializes it — `jsonContentTypeHandler` GET path).
- `wsLink`/`createWSClient` (with `keepAlive` app-level "PING"/"PONG" frames, exponential-backoff `retryDelayMs`, `lazy`) also exist — unused in v1 (§4).

**Consequence:** the entire live-chat transport is available inside the pinned dependency set with **zero new runtime dependencies** — no `ws`, no second server, no new env vars.

## 2. Scope (area 1)

### 2.1 v1 includes

Live text chat, nothing more:

1. **Conversations** — direct messages (exactly 2 participants, one DM per pair) and groups (any user creates; title + 1–50 additional participants).
2. **Messages** — plain text, sent/received live, persisted forever (an ERP keeps history; no TTL), full **history** paginated (cursor `beforeId`, page size ≤ 100).
3. **Live delivery with disconnect-resume** — every chat event carries an SSE id (`tracked()`); a reconnecting client sends `Last-Event-ID` (EventSource does this natively; the tRPC HTTP layer injects it as `input.lastEventId`) and the server replays missed message events from the DB before going live. "No missed messages across reconnects" is a v1 requirement, and the protocol gives it for free.
4. **Minimal presence** — online/offline per user, derived from the server-side subscriber registry (§5.3): a user is online while ≥ 1 live `chat.events` subscription exists. Shown as a dot on conversation-list participants. This is the cheapest honest presence: the WS-era alternative (connection registry on a dedicated socket server) buys nothing here, and true "last seen"/away states are excluded (§2.2).

### 2.2 v1 explicitly excludes (with rationale)

| Excluded | Rationale |
|---|---|
| **Live notifications feed** | Legacy was poll-based and the port is complete and working (`Notifications.tsx`; step 2 stage 12). Converting it is a behavior change to a working feature, not part of "ship live text chat". If it ever moves, the SSE firehose pattern here extends naturally — recorded as future work, not in step 4. |
| Typing indicators, read receipts, **unread badges** | None existed in legacy (the Messages stub was empty). Unread tracking needs a per-user read-cursor table + UI; the most likely first follow-up, deliberately deferred. The schema leaves room (no v1 table blocks adding one). |
| Message edit / delete / reactions | Not in legacy; text-only send/receive is the v1 bar. |
| Attachments / files | "Live **text** chat" per the TODO box. Uploads already exist as a separate domain (`features/file`, HTTP routes); wiring chat to them is future work. |
| Threads, message search, pinned messages | Scope control; additive later. |
| Push / mobile notifications (and the step-5 PWA question) | Step 5 territory; the TODO already resolves `notification.ogg` as the notifications panel's sound, not chat's. |
| Multi-instance fan-out / horizontal scaling | §5.5; single-process ERP today, deployment out of scope. |
| Replacing the legacy `settings.randomNumber` demo subscription | Dropped in step 2 by decision; restoring a demo subscription is not a feature. |

### 2.3 Data model — new feature package `features/chat` (`@bluevoid/chat`)

Per the target layout ("each feature owns its own tables, tRPC router and UI"), chat gets a feature package exactly like `features/expense`/`features/user`: `package.json` with `exports: { ".": "./src/index.ts", "./schema": "./src/schema.ts" }`, deps `@bluevoid/db`, `@bluevoid/trpc`, `@trpc/server`, `drizzle-orm`, `zod` (the `features/user/package.json` shape), `src/{index.ts, schema.ts, router.ts}`. Tables (naming follows the repo convention: snake_case SQL names, camelCase identifiers, `...metadata` audit spread from `@bluevoid/db/metadata` as every table does):

```ts
// features/chat/src/schema.ts
export const chatConversations = pgTable("chat_conversations", {
  id: serial("id").primaryKey(),
  kind: varchar("kind", { length: 16 }).$type<"dm" | "group">().notNull(),
  title: varchar("title", { length: 255 }),          // groups only; required on group creation
  dmKey: varchar("dm_key", { length: 515 }),          // kind="dm": `${min(userId)}:${max(userId)}`, else null
  ...metadata,
});
// partial unique index on (dm_key) WHERE kind = 'dm'  → one DM per user pair, enforced by the DB

export const chatConversationParticipants = pgTable("chat_conversation_participants", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id").notNull().references(() => chatConversations.id, { onDelete: "cascade" }),
  userId: varchar("user_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "restrict" }),
  ...metadata,
});
// unique index (conversation_id, user_id)

export const chatMessages = pgTable("chat_messages", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id").notNull().references(() => chatConversations.id, { onDelete: "cascade" }),
  senderId: varchar("sender_id", { length: 255 }).notNull().references(() => users.id, { onDelete: "restrict" }),
  body: text("body").notNull(),
  ...metadata,
});
// index (conversation_id, id)  → history pagination is `id < beforeId ORDER BY id DESC LIMIT n`
```

Notes (recorded decisions):

- **FK types must match `users.id`, which is `varchar(255)`** (`features/user/src/schema.ts:58`) — hence `varchar(255)` participant/sender columns, exactly the reconciliation the user schema already documents.
- `dmKey` + partial unique index makes "one DM per pair" a DB invariant; creation is transactional find-or-insert with a retry-on-unique-violation for the race (a plain `onConflictDoNothing` against a *partial* index is fiddly in drizzle-kit 0.31 — transaction + catch is the simpler, provable path).
- `senderId onDelete: "restrict"` keeps audit integrity; nothing in the app deletes users today, so this is inert-but-correct.
- No read-cursor table in v1 (§2.2).

**Migration impact on the single journal:** add `export * from "@bluevoid/chat/schema";` to `packages/db/src/schema.ts` (the one aggregation point) and `@bluevoid/chat: "workspace:*"` to `packages/db/package.json` deps. Then `pnpm db:generate` appends **`0002_<name>.sql`** (+ `meta/0002_snapshot.json`, `_journal.json` entry) to the ONE journal in `packages/db/migrations` — existing `0000`/`0001` are untouched; `drizzle.config.ts` needs no change (it aggregates via `schema.ts`). `generate` never touches the DB; `pnpm db:migrate` applies (needs `DATABASE_URL`). Same flow the 0001 migration used.

### 2.4 Router (`chat`, mounted in `apps/web/src/server/router.ts`)

Every procedure: `employeeProcedure` (app convention — every `/erp` page is `requireEmployee`-gated, `apps/web/src/server/rbac.ts`, and every feature write-procedure is employee-gated, `packages/trpc/src/procedures.ts`), zod input on everything, membership checks inside conversation-scoped resolvers (`FORBIDDEN` otherwise — data-dependent, so not middleware).

| Procedure | Kind | Input | Behavior |
|---|---|---|---|
| `chat.conversations.list` | query | – | My conversations, newest-activity first: id, kind, title, participants (id/name/image), last message `{ body, createdAt, senderId } | null`. |
| `chat.conversations.createDm` | mutation | `{ userId }` | Transactional find-or-create by `dmKey`; emits a `conversation` event to both participants. |
| `chat.conversations.createGroup` | mutation | `{ title, userIds }` | `title` 1–100; `userIds` 1–50 (others, deduped, must exist — `FORBIDDEN` on unknown); emits `conversation` to all. |
| `chat.messages.list` | query | `{ conversationId, beforeId?, limit? }` | Membership check; `limit` 1–100 default 50; returns `{ messages (asc), hasMore }`. |
| `chat.messages.send` | mutation | `{ conversationId, body }` | Membership check; rate limit (§6.4); insert; emit `tracked(messageId, message)` to **all** participants including sender (client dedupes by id — simpler fan-out than excluding). |
| `chat.events.subscribe` | subscription | `{ lastEventId? }` | The per-connection firehose (§5.3–5.4): on (re)connect emits a presence snapshot, replays missed `message` events when `lastEventId` is present, then streams live `message` / `conversation` / `presence` events for conversations the subscriber shares. |

`lastEventId` is declared optional in the input schema (the HTTP layer injects it post-parse; declaring it keeps the contract honest). No `packages/trpc` procedure-factory changes are needed: subscriptions chain onto the exported procedure builders (`normalProcedure.subscription(...)` etc. — `t.procedure.use()` returns a builder supporting `.subscription()`).

## 3. Transport (area 2)

**Decision: SSE subscriptions over the existing `/api/trpc` endpoint** (tRPC `httpSubscriptionLink` + the fetch adapter's native SSE support), with queries/mutations unchanged on `httpBatchLink`, split by `splitLink({ condition: (op) => op.type === "subscription" })`.

Why this against the candidates:

1. **vs. same-process WS (attach to Start's server):** impossible without inventing infrastructure — Start's server entry is fetch-only (§1.2): no upgrade events reach it, dev would need a Vite plugin hijacking Vite's upgrade handling, and prod would need a custom Node host that does not exist in the repo and is deployment scope. Rejected on the stack's own server model.
2. **vs. separate WS process on `PORT+1` (the literal legacy shape, `applyWSSHandler`):** viable but strictly worse for v1:
   - It adds a second process to run in dev (the `legacy:dev:wss` dance) and a second port + client URL derivation (`VITE_WS_URL`/port+1) — the legacy scheme was already inconsistent (§1.1).
   - Handshake/security surface appears that SSE does not have: origin allowlist (CSWSH), cookie extraction from the upgrade `IncomingMessage`, `verifyClient` wiring, unauthenticated-socket policy (§6).
   - **The fan-out problem:** with `splitLink`, `chat.messages.send` runs in the Start server process while sockets live in the WS process — the mutation could not push to subscribers without cross-process IPC (Redis/webhook), or moving *all* chat traffic to the WS process (which then dies with it, and loses the resilience of HTTP reads). SSE keeps mutations, subscriptions and the fan-out registry in **one process** — the registry is a plain module singleton, no IPC.
   - Reconnection/resume/heartbeat are built into SSE + EventSource (native auto-reconnect, `Last-Event-ID`, server ping comments) instead of hand-rolled (`createWSClient` keepAlive + backoff + `broadcastReconnectNotification` on SIGTERM).
   - It only *wins* if a future feature needs bidirectional, binary or high-frequency channels. The router API is transport-agnostic server-side (subscriptions already exist), so adding a WS process later is additive — a client link swap plus one adapter — with no rewrite. Deferred, recorded.
3. **vs. raw `ws` (no tRPC):** a bespoke protocol (auth, framing, reconnection, validation) for one feature; tRPC's SSE gives typed subscriptions, zod-validated inputs, session context and error shaping for free. Rejected.
4. **vs. polling for the gaps:** chat needs sub-second push both ways; polling burns requests and latency. (The one legitimate poller in the app — notifications — stays poll-based and out of scope, §2.2.) Rejected as primary; no polling gaps remain for chat because resume covers disconnects.
5. **vs. `httpBatchStreamLink` (JSONL batch streaming):** it streams *query/mutation* results, not subscriptions — wrong tool; `splitLink`'s docs example is batch-vs-batch, not subscriptions. Rejected.
6. **vs. `wsLink` over the same endpoint:** would still need a `ws` server somewhere — see (2). Rejected for v1.

**Recorded risk & mitigation:** tRPC's docs/error wording still label SSE subscriptions "experimental" (`resolveResponse:2079`), even though in the pinned 11.37.2 the API is typed root config and `enabled` defaults to `true`. Mitigations: the version is pinned (`11.37.2` everywhere in the workspace); the design enables it **explicitly** (`sse: { enabled: true, ping: ... }`, §7.1) so a future default change cannot silently disable it; stage B smoke-tests the whole path in dev before anything is built on it. If the flag ever misbehaves, the fallback is candidate (2) — a separate WS process — which this design's router/scope/registry decisions transfer to unchanged (only the transport layer moves).

**Runtime constraints recorded (deployment, out of scope):** SSE needs a non-buffering proxy (nginx: `proxy_buffering off`) and a runtime that supports streaming responses; serverless targets cannot hold the stream (`emitAndEndImmediately` exists for such runtimes). The app is a self-hosted single-node ERP; both are noted for the future deployment work, not acted on.

## 4. Topology (area 3)

**Decision: same process — the TanStack Start server.** The tRPC endpoint, the SSE streams, the chat fan-out registry and the database client all live in the one process that `vite dev` (or the future production adapter) already runs.

- **The replacement target, concretely:** `prodServer.ts` existed because Next.js's fetch/SSR model and the `ws` upgrade model needed a custom Node host to coexist. Start's server *is* a fetch handler served by Vite (dev) or an adapter (prod); SSE rides that same host. So "replace old prodServer.ts" resolves to: **the dedicated WS server disappears; live features are served by the existing HTTP server.** No new entry file, no `ws` dependency, no `WS_PORT`/`VITE_WS_URL` env vars, no second process in any environment.
- **Connection lifecycle:** a chat client's live connection is one `EventSource` GET (`/api/trpc/chat.events?input=...`) per mounted `chat.events` subscription. Server side: the fetch adapter runs the subscription's async generator; when the client goes away, `req.signal` aborts and the generator's cleanup runs (registry unregister). No keep-open sockets beyond the stream itself; no upgrade state.
- **Heartbeat:** server-side SSE ping comments every **25 s** (`sse.ping: { enabled: true, intervalMs: 25_000 }` — spec comment lines; they keep proxies/browsers from idle-timing-out the stream; `EventSource` ignores them semantically). No client-side heartbeat is needed or possible in SSE (it is server→client only; client liveness is irrelevant — mutations are independent HTTP requests). The `wsLink`-style app-level PING/PONG machinery is not used.
- **Reconnection strategy:** browser-native `EventSource` auto-reconnect (built into the platform), with `Last-Event-ID` sent automatically → the tRPC HTTP layer injects `input.lastEventId` → the subscription **replays missed message events from the DB** (`id > lastEventId` across the user's conversations, emitted as `tracked` events) and re-emits the presence snapshot on every (re)subscribe. List freshness (conversations, participants) does not need resume-perfection: react-query `staleTime` (10 s in this app) + invalidation on `conversation`/`message` events covers it; recorded as accepted eventual consistency for lists, exact for messages. On unrecoverable stream error the tRPC react-query integration surfaces it; the chat UI shows the connection state via the presence indicators (§8).
- **Graceful shutdown:** process exit ends the streams; clients reconnect with their backoff and resume. The legacy `SIGTERM → broadcastReconnectNotification()` ritual has no SSE equivalent and needs none (that notification exists to make WS clients re-handshake to a *new* server process; EventSource reconnects on its own). Recorded as a deliberate legacy deviation.
- **Multi-instance (brief; no deployment):** the fan-out registry (§5.3) is a per-process module singleton — correct for the single-instance self-hosted ERP this is. Scaling to N app instances would need a shared bus (e.g. Postgres `LISTEN/NOTIFY` or Redis) between the process handling `send` and the processes holding subscriber streams; Postgres is already there, so `LISTEN/NOTIFY` is the noted future path. Out of scope, recorded.

## 5. Handshake + security (area 4)

### 5.1 Session over the wire — nothing new

The SSE subscription is an ordinary same-origin `GET /api/trpc/...`: the browser attaches the Better Auth session cookie automatically (same-origin `EventSource` sends cookies; `withCredentials` is only needed cross-origin), and the request lands in the **existing** tRPC context — `fetchRequestHandler`'s `createContext: () => ({ session: await getSessionFromHeaders(req.headers) })` (`apps/web/src/server/rpc.ts:23–25`), with its recorded fail-closed contract (`apps/web/src/server/session.ts`: unconfigured auth ⇒ session `null` ⇒ protected procedures deny). There is **no token exchange, no cookie extraction from upgrade requests, no connectionParams credential, no new handshake code**. The legacy `createTRPCContextForWSS` (with its `// TODO: improve how context is handled in wss`) simply never gets ported — recorded.

### 5.2 Origin / CSRF posture

No new surface: the endpoint is same-origin (no CORS is opened anywhere in the app), and `EventSource` is subject to the same origin policy as `fetch`. The WS-era CSWSH concerns (forged `Origin` on an upgrade, `verifyClient` allowlists) do not exist here. Recorded: the existing HTTP posture *is* the posture.

### 5.3 Role gating + authorization

- **Route:** `/erp/chat*` uses `beforeLoad: requireEmployee()` — the established gate (`apps/web/src/server/rbac.ts`; same as `/erp`, `/erp/task`).
- **Procedures:** `employeeProcedure` on every chat procedure (§2.4) — consistent with every feature write-path and with the route gate. (The Better Auth session gate already denies "normal" users sessions at creation — `apps/web/src/server/auth.ts:118–131` — so this is defense-in-depth, not the primary control.)
- **Message authorization (data-dependent, in-resolver):** every conversation-scoped procedure verifies the session user is a `chat_conversation_participants` row for that conversation → `FORBIDDEN` otherwise. The firehose filters server-side: a connection only ever receives events for conversations it shares with the sender/target — `presence` events likewise only for users sharing ≥ 1 conversation with the subscriber (privacy + noise).

### 5.4 Payload validation

zod on every input at the boundary (the repo's convention; v11 surfaces Zod errors in the error payload — `packages/trpc/src/trpc.ts` header comment): `body` text 1–4000 chars (trimmed), `title` 1–100, `userIds` array 1–50 of varchar(255) user ids, `limit` 1–100 default 50, `beforeId` optional positive int, `lastEventId` optional string. The fan-out payload shape is fixed server-side (message rows + participant summaries); nothing user-controlled is echoed unvalidated.

### 5.5 Rate limiting posture

v1 = lightweight, in-process, per-user token bucket in `features/chat` (module singleton, same home as the fan-out registry): **30 messages/min sustained, burst 10** on `chat.messages.send` → `TRPCError({ code: "TOO_MANY_REQUESTS" })` (code exists in 11.37.2, §1.3). Rationale: the only abuse surface is one session-authenticated internal endpoint; zod size caps bound payload cost; a connection cap is unnecessary because there are no sockets to hold (each "connection" is one HTTP stream per mounted page — a user with the chat page open in 5 tabs holds 5 streams, which is fine and self-limiting). No IP-based machinery (same-origin, session-gated, internal tool). Recorded: if chat ever becomes multi-tenant-exposed, revisit with a proper limiter.

## 6. tRPC v11 integration specifics (area 5)

Built on the decisions already recorded in the repo: superjson everywhere, **transformer as link options** (v11.37 moved it out of client options — `apps/web/src/lib/trpc.tsx:44–45`), one shared `initTRPC` instance in `packages/trpc`.

### 6.1 Server — the one change to `packages/trpc`

`packages/trpc/src/trpc.ts`: add SSE config to the existing `initTRPC.context<Context>().create({ transformer: superjson })`:

```ts
const t = initTRPC.context<Context>().create({
  transformer: superjson,
  sse: {
    enabled: true,                          // explicit, not default-reliant (§3 recorded risk)
    ping: { enabled: true, intervalMs: 25_000 },  // §4 heartbeat
  },
});
```

This is the **only** change to the shared package (the root config is where the fetch adapter reads SSE options from — `resolveResponse:1975`, §1.3). No per-path function form needed in v1 (only one subscription exists). No `packages/trpc` procedure-factory additions (subscriptions chain on existing builders, §2.4).

### 6.2 Client — `TrpcProvider` link shape

`apps/web/src/lib/trpc.tsx` becomes:

```tsx
const [trpcClient] = useState(() =>
  trpc.createClient({
    links: [
      splitLink({
        condition: (op) => op.type === "subscription",
        true: httpSubscriptionLink({
          url: "/api/trpc",
          transformer: superjson,   // recorded v11.37 decision: transformer in link options
        }),
        false: httpBatchLink({
          url: "/api/trpc",
          transformer: superjson,
        }),
      }),
    ],
  })
)
```

Recorded specifics:

- **Subscriptions vs custom ws channels:** subscriptions ride tRPC's own SSE protocol via `httpSubscriptionLink` — **no custom ws channel, no hand-rolled event bus on the client**. The firehose design (§5.3 server-side) is a single tRPC subscription, so client code is ordinary `trpc.chat.events.useSubscription(undefined, { onData })`.
- **`splitLink` by `op.type`** (v11.37 has it — §1.3; the legacy v10-rc app had no split and sent *everything* over `wsLink`, which is why legacy prod needed `WSS_URL` — recorded as the anti-pattern this avoids). Queries/mutations stay on `httpBatchLink`: unchanged behavior for all 16 features, and the app keeps working (reads included) if the stream ever drops.
- **SSR:** `TrpcProvider` renders during SSR (`__root.tsx`), but `httpSubscriptionLink` constructs its `EventSource` only when a subscription *operation* executes — subscriptions never run server-side, so no ponyfill/window guard is needed. (Node 22 has a global `WebSocket` but no `EventSource`; irrelevant since no server-side op runs.)
- **No `connectionParams`** anywhere — the cookie is the credential (§5.1).
- **Query-key/cache integration:** `useSubscription` events update the react-query cache directly: `message` → append to that conversation's `chat.messages.list` cache (dedupe by id) + invalidate `chat.conversations.list`; `conversation` → invalidate `chat.conversations.list`; `presence` → update a client-side presence map (plain module store or a `chat.presence` query-key cache — implementer's choice within the page, no architectural impact).

### 6.3 Feature-package shape

`features/chat` mirrors `features/user`/`features/expense` exactly: `exports` `.` + `./schema`, `src/index.ts` re-exporting `./router` (and the schema subpath for the db aggregation), router built on `@bluevoid/trpc`'s shared instance. Mount in `apps/web/src/server/router.ts` as `chat: chatRouter` (with the usual header comment recording the design source). `apps/web` + `packages/db` gain the workspace dep.

## 7. GUI direction (area 6)

High level only — implementation stages build on it; the step 6.5 shadcn sweep refines later.

### 7.1 Where it lives

- **Route:** `apps/web/src/routes/erp/chat/index.tsx` (conversation list + empty state) and `apps/web/src/routes/erp/chat/$conversationId.tsx` (thread) — path-param convention exactly like `routes/erp/task/{index,$id}.tsx` and `routes/erp/customer/{index,$id}.tsx`; both `beforeLoad: requireEmployee()`. Selected conversation is in the URL (shareable, tab-friendly).
- **Header chrome:** revive the Messages affordance at its legacy position — replace the preserved `{/* <Messages /> */}` comment in `apps/web/src/components/layout/Header.tsx` (between `<Search />` and `<Notifications />`) with a `Link to="/erp/chat"` icon button (`IconMessageCircle2`, same `rounded-full border-stone-800 bg-stone-800` styling as the bell). **No unread badge in v1** (§2.2).
- **Sidebar navigation:** add a `chat` entry to `components/layout/Navigation/navigationData.tsx` — `{ label: "Czaty", Icon: IconMessageCircle2, href: "/erp/chat", entryName: "chat", gradient: {...} }`, not `debug` (always visible, like calendar/order/…). Labels in that file are hardcoded Polish by existing convention (all entries are), and `entryName: "chat"` makes the active-state check (`entryName === pathname.split("/")[2]`) work. No dictionary key is required for the nav label: the nav buttons render `navigationData.label` directly (`NavButton.tsx:53`), and the one lookup that does consult the dictionary (`getNameFromTranslation`, `Navigation.tsx:30–45,79` — the collapsed-nav header) tolerates a missing key (`warehouse` is an existing keyless entry; a `chat` *object* namespace without `.plural` is safely ignored by it anyway).

### 7.2 Page behavior

- **List pane:** conversations sorted by last activity; row = Avatar(s) + title/DM counterpart name + online dot (presence map) + last-message preview + time (dayjs, already app-wide via `@/lib/dayjs`). New-DM affordance: a user picker — reuse the **employee-object picker pattern** the order domain already established (`features/user/src/validator.ts` employee objects; the order page's MultiSelect is the in-app precedent) — a `MultiSelect`/`Command`-based picker over the employee list, not a new component.
- **Thread pane:** messages in a `ScrollArea` (auto-scroll to bottom on new event when already near bottom), sender name + time + body (plain text, escaped by React — no markdown in v1), own messages right-aligned; composer = `Textarea` (Enter sends, Shift+Enter newline) + send `Button`, optimistic insert on send (dedupe by id when the firehose echo arrives), `Skeleton` while history loads, "load more" on scroll-to-top (`beforeId` cursor).
- **Mobile:** the app's established `useIsMobile` pattern — list and thread swap (thread shows a back button), no `Sheet` needed (recorded: chosen over Sheet for consistency with the ported pages' mobile handling).
- **Connection state:** presence dots + a subtle "reconnecting" hint driven by the subscription's error/state (react-query `isFetching`/error on the subscription) — no bespoke WS status widget.

### 7.3 Components

`apps/web` does **not** import `@bluevoid/ui` today (verified: zero imports in `apps/web/src`; the app uses its ported app-local `@/components/ui/*`, e.g. `Notifications.tsx:38–43`). Chat UI therefore uses the app-local primitives, which are the same shadcn lineage: `Avatar`, `Badge` (online dot), `Button`, `ScrollArea`, `Separator`, `Skeleton`, `Textarea`, `Tooltip`/`SimpleTooltip`, `MultiSelect`/`Command` (user picker), `Card` where it fits. Recorded for step 6.5: when the shadcn sweep reconciles `@/components/ui` with `packages/ui`, chat follows whatever the sweep standardizes on — no chat-specific migration debt.

### 7.4 i18n

All chat UI strings go through `@bluevoid/i18n` as a **`chat` object namespace** in both `packages/i18n/src/locales/en.json` and `pl.json` (the dictionaries are structurally pinned by the parity test — `packages/i18n/src/i18n.test.ts` "the two dictionaries must stay structurally identical"; default locale `pl`). Keys (v1): `chat.title`, `chat.new_conversation`, `chat.new_dm`, `chat.new_group`, `chat.group_title`, `chat.pick_members`, `chat.message_placeholder`, `chat.send`, `chat.online`, `chat.offline`, `chat.no_conversations`, `chat.select_conversation`, `chat.load_more`, `chat.today`, `chat.error_send`, `chat.reconnecting`. (Recorded deviation from the legacy-faithful hardcoding precedent in Notifications/etc.: *new* features use i18n properly; the hardcoded-Pllish precedent stays for legacy ports only.) Nav label stays hardcoded in `navigationData.tsx` per §7.1.

## 8. Implementation staging proposal (area 7)

Three sequential stages; each ends with battery green + typecheck/lint clean + **commit and push to `new_2026`** (workflow rule). The orchestrator can dispatch them in order without re-deriving anything from this doc.

### Stage A — chat data + HTTP API (no live yet)

**Builds:** `features/chat` package (schema per §2.3, router per §2.4 minus `chat.events.subscribe`, `src/index.ts`, package scaffolding mirroring `features/user`); `packages/db` aggregation + dep; `pnpm db:generate` → migration `0002_*.sql` in the single journal; mount `chat` in `apps/web/src/server/router.ts`; workspace deps. Unit tests in the feature package (vitest, `--passWithNoTests` convention) for the parts that carry logic: `dmKey` find-or-create, membership-check authorization, pagination cursor.
**Proves:** chat CRUD + authorization + persistence work over the existing HTTP tRPC surface (exercisable via `pnpm db:migrate` + a dev-server tRPC call or a small script); the journal grows cleanly; battery stays green.
**TODO box closed:** none yet (prerequisite stage).

### Stage B — live transport (SSE foundation + firehose)

**Builds:** `sse` config in `packages/trpc` (§6.1); `chat.events.subscribe` (async generator, presence snapshot, `lastEventId` replay, `tracked()` envelopes) + the in-process fan-out registry + the send rate limiter (§5.5, wired into `chat.messages.send`); client `splitLink` + `httpSubscriptionLink` in `TrpcProvider` (§6.2); a minimal dev verification path (the two-pane UI does not exist yet — verify via browser devtools/console against a stub component or direct `useSubscription` in a scratch route that is removed, or via curl with a session cookie — implementer's choice, evidence required).
**Proves (dev smoke, evidence in the commit message or stage report):** two browser sessions exchange messages live; presence dots flip on open/close; killing and restarting the dev server reconnects and replays missed messages via `Last-Event-ID`; an unauthenticated/no-session call is denied (`FORBIDDEN`); rate limiter rejects a burst with `TOO_MANY_REQUESTS`; battery green.
**TODO boxes closed:** "Replace old `prodServer.ts` (Node http + ws WebSocketServer + tRPC `applyWSSHandler` on PORT+1)" — **box semantics under this design:** the legacy dedicated-server pattern is retired and the live transport it existed for is serving in the new stack with no replacement server (§4); and the design-kickoff box is already closed by this doc.

### Stage C — chat UI (ships the feature)

**Builds:** routes `erp/chat/index.tsx` + `erp/chat/$conversationId.tsx` (§7.1–7.2); Header Messages button (replacing the preserved stub comment); navigationData entry; `chat` i18n namespace in en+pl (parity test green); cache-integration hooks (§6.2); optimistic send + presence overlay.
**Proves:** a usable chat — two browsers, send/receive live, history pagination, presence, mobile layout, en/pl strings; battery green; `pnpm --filter @bluevoid/web typecheck` + `lint` clean. (Recorded: `apps/web` has no test script today — adding an app-level test runner is **not** step-4 scope; component-level assurance comes from the UI primitives' existing tests in `packages/ui` and the manual dev-run evidence.)
**TODO box closed:** "Ship live text chat as the first WS feature."

**Ordering rationale:** A is independently testable and unblocks nothing-but-itself; B isolates every risky transport question (SSE flag, resume, fan-out, auth) behind a tiny surface so a failure can't be confounded with UI work; C is then pure product surface. If the orchestrator prefers fewer dispatches, A+B may merge — B's smoke evidence still stands on its own.

## 9. Verification of this design stage

- Docs-only change: no source, config, schema or lockfile touched; the test battery is unaffected by construction and was run green at this HEAD as a baseline (`pnpm test` from repo root, Node 22 via nvm: all workspace packages report `Done`; `packages/ui` 316/316, `packages/test-pages` 53/53, feature packages pass — no failures).
- Every stack claim above cites a file:line or an installed-dist path; the two load-bearing external facts (Start's fetch-only server entry; tRPC 11.37.2's root-config SSE + `tracked`/`Last-Event-ID` resume) were verified against the built `apps/web/dist/server/server.js` and the installed `@trpc/server`/`@trpc/client` 11.37.2 dist respectively (§1.2, §1.3), not assumed.
- Committed and pushed to `new_2026` per the workflow rule (commit message records the decisions + this doc's path).

## 10. Decision log (for the commit message and future readers)

1. SSE over the existing HTTP endpoint instead of any WS topology — Start's server is fetch-only (§1.2), so WS would require inventing dev+prod server infrastructure that is deployment scope; SSE rides the existing host, keeps mutations/subscriptions/fan-out in one process, and needs zero new dependencies (§3).
2. The legacy dedicated WS server (`prodServer.ts`/`wssDevServer.ts`, PORT+1) is not ported and not replaced by a new server — its role is absorbed by the existing HTTP server; the TODO box is closed by stage B under that interpretation (§4, §8).
3. `initTRPC` root config gets an explicit `sse: { enabled: true, ping: { enabled: true, intervalMs: 25_000 } }` rather than relying on the 11.37.2 default, because the feature's docs/error wording still says "experimental" (§6.1).
4. All chat procedures are `employeeProcedure` + `requireEmployee` route gate (app convention; the Better Auth session gate already excludes "normal" users) (§5.3).
5. One DM per user pair enforced by `dmKey` + partial unique index, transactional find-or-create (§2.3).
6. Presence = live-subscription registry (online while ≥ 1 `chat.events` subscription), no last-seen/away states; firehose filtered to shared conversations (§4, §5.3).
7. Messages resume-perfect via `tracked()` + DB replay on `Last-Event-ID`; conversation lists accepted as eventually consistent (staleTime + invalidation) (§4).
8. Rate limiting: per-user token bucket 30/min burst 10 on send → `TOO_MANY_REQUESTS`; no socket caps (no sockets) (§5.5).
9. Exclusions: live notifications feed stays poll-based; typing/read-receipts/unread/edit/delete/attachments/search/push deferred (§2.2).
10. Chat UI uses app-local `@/components/ui` primitives (the app imports no `@bluevoid/ui` today); step 6.5 sweep reconciles later; nav label hardcoded per `navigationData.tsx` convention; page strings under a `chat` i18n namespace in en+pl (§7).
11. Staging: A (data+API) → B (live transport, closes the prodServer-replacement box) → C (UI, closes the chat box); A+B may merge (§8).