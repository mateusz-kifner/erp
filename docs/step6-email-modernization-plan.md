# Step 6 — Email client modernization plan (TODO 6.3)

> **Status:** plan complete (docs-only; no code in this stage). 2026-12-24, branch `new_2026`, base HEAD `c89296a8`.
> **S15 closeout (2026-12-25):** program closed — the LAST email stage (S15: settings surface + Google OAuth GUI, §5/§7) landed; full battery green against the closeout code (1593 pass + 14 skip, 0 failures — with `DATABASE_URL` the 159 DB tests the no-DB skip convention omits were executed and passed; the program's convention count is 1434 pass + 173 skip), end-to-end acceptance run in real Chromium across BOTH flag phases (Google OAuth fully MOCKED — the live-test ban held; start route probed with `maxRedirects: 0` + a browser-side guard counting Google-domain touches = 0); TODO 6.4 checked. The one factual correction this program found (the §3.1 threadKey rule, recorded by S2 in commit `cd82e92b`) is folded into §3.1 below, attributed. Stage report: `/home/tyfon/ERP_ARTIFACTS/step6-email-s15-report.md`.
> This document closes the TODO box "6.3 Email client modernization — extensive written plan FIRST (committed to docs/)". The implementation boxes (6.4 stages) stay open; §7 proposes the stage order the orchestrator dispatches.
> Every claim about the current stack is evidence-backed against the repo at HEAD (file:line cites) or against the installed dependency dists (`node_modules/.pnpm/...`, cited as `imapflow/`). Format precedent: `docs/step4-ws-design.md`.
> Operator asleep — every decision below is recorded with its rationale; §8 lists the residual risks with best-judgment defaults so nothing blocks an implementer.

## 0. Decisions at a glance

| Area | Decision |
|---|---|
| Mail store | **The database becomes the client's store.** `email_messages` (features/email-message) gains the state a modern client needs (seen/starred/thread refs); the list/reading UI reads the DB; IMAP remains the transport, pulled by a new sync engine. Live-IMAP-per-view (today's pattern) is retired from the new UI but the existing live procedures stay mounted for compatibility. |
| GUI | **Three-pane client** (folder sidebar / message list / reading pane) built from the app-local `@/components/ui` shadcn-style primitives — NOT `@bluevoid/ui` (§4.3 records why, and how the 6.5 sweep reconciles it later). Compose is a large overlay (Dialog desktop / Sheet mobile) with the existing tiptap stack. Routes keep their current shape (`/erp/email/$user/$mailbox[/$uid]`). |
| Sync | **Manual sync button + client-driven interval (60 s while the email page is mounted) + SSE push** of progress and new-mail events on the step-4 transport (`splitLink` + `httpSubscriptionLink`, `tracked()` resume). No server cron (Start has no startup hook); IMAP IDLE deferred (§6). |
| Google OAuth | **Optional, env-flag gated** (`EMAIL_GOOGLE_OAUTH` + `GOOGLE_CLIENT_ID/SECRET`). **XOAUTH2 over the existing imapflow pipeline** — imapflow 1.0.164 speaks XOAUTH2/OAUTHBEARER natively via `auth.accessToken` (`imapflow/lib/imap-flow.js:933-934`, `imapflow/lib/commands/authenticate.js:13-25`); no Gmail API, no new SDK. Tokens encrypted at rest (AES-256-GCM) in a new `email_oauth_tokens` table. **Never live-tested**: mocked token exchange, flag-off gates, fake-IMAP XOAUTH2 capability test (§5). |
| Send | **nodemailer per credential** (`smtp_host/smtp_port/smsecure` columns; fallback to the app-level `EMAIL_SERVER_*` magic-link transport shape), XOAUTH2 auth for Google credentials. Compose/reply/reply-all/forward/drafts/signature are v1. |
| Data model | Additive-only migration `0003` in the single journal: columns on `email_messages` + `email_credentials`, new tables `email_sync_state` and `email_oauth_tokens` (§3). |
| Security fix | `email.getAllConfigs` today returns credential rows **including the plaintext password** to the browser (`features/email/src/router.ts:64-75`); the plan strips secrets from every client-facing payload (§3.5). Recorded deviation from the faithful-port rule. |
| Staging | 15 sequential stages (§7), roughly one per function per the operator's words; each lands battery-green and independently verifiable offline. |

Rejected alternatives (reasoning in §4/§5/§6): Gmail API for mail access, `@bluevoid/ui` adoption for this surface now, server-side cron/IDLE sync in v1, custom labels in v1, OS push notifications in v1.

## 1. Evidence: what exists today

### 1.1 The current email stack

**Tables** (two features, four tables):

- `features/email/src/schema.ts:19-28` — `email_credentials`: `id, host, port(993), user, protocol("imap"), password, secure` (the legacy quirk: the column is named `"boolean"`), `...metadata`. **The password is a plaintext `varchar(255)`** (`:25`).
- `features/email/src/schema.ts:37-50` — `email_credentials_to_users` join (composite PK).
- `features/email-message/src/schema.ts:21-39` — `email_messages`: `subject, from, to, date, html, text, messageId, messageUid, mailbox, clientUser, headerLines[] (raw header lines), textAsHtml, messageFileId→files, ...metadata`. **No seen/unread, no star, no labels, no threading refs as columns** (References/In-Reply-To survive only inside the `headerLines` dump written by `transfer.ts:185`).
- `features/email-message/src/schema.ts:53-66` — `email_messages_to_files` join (the legacy quirk: the column is named `email_messages_id`).

**Routers:**

- `email` (`features/email/src/router.ts:63-184`): `getAllConfigs` (returns full credential rows, password included), `getFolders`/`getFolderTree` (live IMAP `LIST`/`LISTTREE`, per-call connect+logout), `getAll` (live IMAP envelope fetch over a **sequence-number window** `start:stop`, `fetch.ts:105-122`), `getByUid` (live IMAP download+parse, never stored), `downloadByUid` (the manual sync trigger → `transferEmailToDbByUId`), `oldSearch` (IMAP `SEARCH OR{from,subject}`, first `take` hits, `fetch.ts:58-65`).
- `emailMessage` (`features/email-message/src/router.ts:21-67`): getById/getManyByIds/create/deleteById/update + DB `oldSearch`/`simpleSearch`. Nothing folder/flag/thread-aware.
- Credential management lives in `features/settings/src/router.ts:29-81` (`getAllMailCredentials`/`createMailCredential`/`deleteMailCredential`) — stage-D ownership decision.

**IMAP pipeline** (`features/email/src/imap/`): `fetch.ts` (list/search), `download.ts` (`.eml` disk cache under `cache/email/`, optional ClamAV via `isClamEnabled()`, mailparser parse, 100×100 jpeg attachment previews via sharp `download.ts:117-135`), `transfer.ts` (idempotent DB insert of one message + files + joins; `alreadyTransferred` guard `transfer.ts:66-80`), `folders.ts`, `utils.ts` (cache filename hashes `pass ?? accessToken` — `imap/utils.ts:33-38`, so the cache naming **already anticipates an access token**), `config.ts` (`mailDir`, `uploadDir`, `ensureEmailDirs`, `isClamEnabled`). Every function connects and logs out its own client (per-call lifecycle, recorded in the router docblock `router.ts:11-16`).

**Routes (stage D port):** `apps/web/src/routes/erp/email/index.tsx` (redirect to first IMAP client's INBOX, else the "no emails configured" `Workspace`), `$user/index.tsx` (client picker), `$user/$mailbox/index.tsx:112-201` (MultiTabs client strip + `EmailFolderTree` + `EmailList` + a dead `EmailSendModal`), `$user/$mailbox/$uid.tsx:100-173` (`EmailViewApi`). Supporting components in `apps/web/src/page-components/erp/email/`: `EmailList.tsx:30-57` (two live IMAP queries; DB-free; IMAP search enabled only past 3 chars), `EmailViewApi.tsx:71-78` (live `getByUid` per open), `:95-119` (the "attach to order" effect: `downloadByUid` transfer then order update — **the ERP hook that must not regress**), `:217-259` (attachment cards + download links), `EmailView.tsx:25,53-70` (DOMPurify-sanitized HTML body render), `EmailFolderTree.tsx` (live `listTree` per mount, special-use icons), `EmailSendModal.tsx:26-88` (dead legacy stub — every input commented out; the pencil tab that opened it is commented out in legacy too).

**Settings:** `apps/web/src/routes/erp/settings/email-credentials.tsx` + `page-components/erp/settings/EmailCredentialsPage.tsx:44-80` — manual form (host, port, user, password, secure checkbox, protocol select), hidden entirely in demo mode (`config.demo`).

**Port record and its recorded limitations:** `/home/tyfon/ERP_ARTIFACTS/step2-stage-d-report.md` — no cron anywhere ("the only sync trigger is the manual `email.downloadByUid`", §"IMAP wiring", lines 68-72); fake-IMAP fixture precedent (`/tmp/opencode/fake-imap.mjs` + the in-test fixture, lines 33-39, 107-118); the message view showed headers+attachments because the fixture `.eml` carried no body (lines 40-42) — the ported `EmailView` does render a sanitized body (`EmailView.tsx:53-70`).

### 1.2 The "really limited" baseline (what the operator sees today)

The legacy app (`src/pages/erp/email`, `src/server/api/email`) and its 1:1 port are the same thing; the port changed nothing functional. Concretely missing against a modern minimal client:

1. No compose/send/reply/forward at all (the only send affordance is a dead modal).
2. The list is **live IMAP envelopes, re-fetched per page visit** — no local store, so no star, no unread state, no drafts, no labels, no bulk actions, no offline-tolerant rendering; opening one message re-downloads and re-parses it over IMAP every time.
3. Search is IMAP `SEARCH OR{from,subject}` limited to the first `take` hits (`fetch.ts:58-65`), UI-gated to >2 chars (`EmailList.tsx:55`).
4. No threading, no conversation view; no sync status/progress; no unread counts; no keyboard shortcuts; no notifications.
5. One message in the DB only when someone manually triggers "attach to order" (`EmailViewApi.tsx:95-119`) — the DB store exists but nothing populates it for browsing.

### 1.3 Machinery to reuse (verified present)

- **tiptap editor stack:** `apps/web/src/components/editable/EditableRichTextSSR.tsx` — StarterKit + Underline + Link + Superscript + Subscript + Highlight + TextAlign (`:255-264`), a 25-control toolbar table (`:54-229`), turndown for the plain-text copy (`:231,303-309`), lazy wrapper `EditableRichText.tsx:6`. Nine tiptap packages at 2.5.9 in `apps/web/package.json` (step-3 report §1 box 6). **Caveat:** the component is coupled to the `Editable` context API (`useEditableContext`, `DisplayCellExpanding`, focus/submit semantics `:248,276-288`) — the compose editor reuses the *extension set and toolbar pattern*, not the component (§4.4).
- **Uploads pipeline:** `POST /api/upload` (`apps/web/src/routes/api/upload.ts:47-124`) — formidable via `@bluevoid/file`'s `uploadFiles`, session-gated, field name `files`, returns `files` rows; `GET /api/files/$fileName` serves downloads; `files` table (`features/file/src/schema.ts:13-27`) stores `filepath/originalFilename/filename/mimetype/size/width/height/hash/token`. Compose attachments reuse this end-to-end.
- **SSE live transport (step 4):** client links already split by op type (`apps/web/src/lib/trpc.tsx:56-69`, `splitLink` + `httpSubscriptionLink` on `/api/trpc`); SSE enabled at the tRPC root (`packages/trpc/src/trpc.ts:51-54`, ping 25 s); proven patterns to copy: the in-process fan-out registry (`features/chat/src/registry.ts`), the `tracked()`-enveloped subscription with `lastEventId` replay (`features/chat/src/router.ts:556-601`), and the per-mounted-page client hook that reconciles react-query cache (`apps/web/src/page-components/erp/chat/useChatEvents.ts:1-50`).
- **Seed + demo mode:** `packages/db/src/seed.ts` (truncate+insert across 19 tables incl. `email_messages`/`email_credentials`, idempotent, production-guarded), `packages/db/src/demo-reseed.ts` (24 h reseed, marker in home dir), `DEMO` env flag (`apps/web/src/server/env.ts:64`). Seed already carries email edge cases (unix-0 `date`, negative `messageUid`, long html — `seed.ts:58-75`).
- **i18n:** `packages/i18n` en/pl JSON with a structural-parity test (`packages/i18n/src/i18n.test.ts`, `collectKeyPaths`); the `chat` namespace (`locales/en.json:176-`) is the precedent for a nested feature namespace.
- **Design language:** Tailwind 4 (`tailwindcss` 4.3.5, `apps/web/package.json:108`) with `shadcn/tailwind.css` + oklch token set (`apps/web/src/styles.css:1-9,46-164`), Geist font, `child-hover` variant; the email nav gradient is `#E8590C → #F08C00` (`apps/web/src/components/layout/Navigation/navigationData.tsx:49-55`); current look in `/home/tyfon/ERP_ARTIFACTS/step2-email-{mailbox,message,archive}-mid.png` (orange icon rail, white `rounded bg-white shadow-lg dark:bg-stone-800` cards); the two-pane + mobile-swap pattern to follow is chat (`apps/web/src/page-components/erp/chat/ChatPage.tsx:1-11`) with `useIsMobile` (`apps/web/src/hooks/useIsMobile.ts`).
- **nodemailer** already a dependency: `apps/web/package.json:96` (10.6.8), used for magic-link mail (`apps/web/src/server/auth-email.ts:36-43`) — the transport-construction precedent for per-credential SMTP.
- **Crypto:** `node:crypto` is already used in-feature (`features/email/src/imap/utils.ts:3` createHash); `BETTER_AUTH_SECRET` exists in the env contract (`apps/web/src/server/env.ts:38`) and can seed a derived key (§5.4).
- **Migration journal:** single journal `packages/db/migrations/` with `0000/0001/0002` + `meta/_journal.json`; aggregation point `packages/db/src/schema.ts` (step-4 design §2.3 documents the `db:generate` flow).
- **Fake-IMAP test fixture:** `features/email/src/imap/imap.test.ts:1-60` — a plain-socket fake IMAP server inside vitest (no TLS, no network); DB-dependent tests skip when `DATABASE_URL` is unset (same file header). This is the offline-verification backbone for every stage below.

### 1.4 imapflow OAuth2 support (verified in the installed dist)

`imapflow@1.0.164` (the pinned version, `features/email/package.json:28`):

- `imapflow/lib/imap-flow.js:933-934` — when `options.auth.accessToken` is set, login goes through `AUTHENTICATE` instead of `LOGIN`.
- `imapflow/lib/commands/authenticate.js:13-25` — it handles `AUTH=OAUTHBEARER` (SASL OAUTHBEARER) and `AUTH=XOAUTH`/`AUTH=XOAUTH2` (SASL `user=<u>\x01auth=Bearer <t>\x01\x01`), base64-encoding the SASL response and parsing Google-style error responses.
- `features/email/src/imap/utils.ts:33-38` — the `.eml` cache filename already hashes `pass ?? accessToken`, so cached mail keeps working per credential when a token replaces a password.

**Consequence:** OAuth2 against Gmail needs **zero pipeline changes** — `createImapClient` (`features/email/src/router.ts:50-61`) passes `accessToken` instead of `pass` for oauth2 credentials. This is decisive for §5.

## 2. Feature inventory and adjudication (area 1)

Bar: "all functions a modern user would expect from a minimal email client" (Gmail/Outlook/Apple-Mail-lite tier), constrained by the ERP context: mail credentials are per-user rows synced over IMAP into `email_messages`; the client is an employee screen, not a public mailbox.

| # | Function | Verdict | Rationale |
|---|---|---|---|
| 1 | Compose with rich text (tiptap) | **IN** | Core of any modern client; the editor stack exists (§1.3). Send path §4.4/§7-S6. |
| 2 | Reply / Reply-all / Forward | **IN** | Trivial over compose (header prefill + `In-Reply-To`/`References` set); modern users expect it in the first minute. |
| 3 | Attachments on compose (upload) | **IN** | Reuses `/api/upload` + `files` table as-is; sent attachments stored as `files` rows referenced by the sent `email_messages` row. |
| 4 | Received attachments: view/download/previews | **IN** (keep + upgrade) | Exists today (`EmailViewApi.tsx:217-259`); the new reading pane renders an attachment grid with the existing image previews. |
| 5 | Search (subject/from/to/body) | **IN** | DB-backed (synced store) with debounce; replaces the IMAP-only search in the UI. IMAP `SEARCH` stays mounted but unused by the new UI (compat). |
| 6 | Folders (INBOX/Sent/Drafts/Trash/Archive + IMAP folders) | **IN** | `mailbox` column is the folder discriminator; IMAP tree remains visible for live folders; system folders are DB-side (§3.2). |
| 7 | Custom labels | **DEFERRED** | Overlaps IMAP special-use folders for 95 % of triage; needs a per-user label table + sync mapping + UI. Schema leaves room (no v1 table blocks adding one). First follow-up candidate. |
| 8 | Star / flag | **IN** | One boolean + toggle + virtual "Starred" folder; IMAP `\Flagged` best-effort STORE. |
| 9 | Mark read/unread | **IN** | `seen` boolean seeded from IMAP `\Seen` at sync; toggle writes DB + best-effort STORE. |
| 10 | Archive | **IN** | DB `mailbox→Archive` + best-effort IMAP MOVE to the Archive special-use folder (§3.2). |
| 11 | Delete → Trash → permanent delete | **IN** | Trash = folder value; permanent delete purges DB rows (+ best-effort IMAP DELETE). Undo toast for trash (client-side, 10 s) — cheap, expected. |
| 12 | Drafts (+ autosave) | **IN** | DB rows `mailbox='Drafts'`; debounced autosave on compose close/edit; explicit save button. Server-side Drafts-folder APPEND deferred (drafts are local-first, recorded §3.2). |
| 13 | Threading / conversation view | **IN (minimal)** | `threadKey` stored at sync (§3.1); list groups by thread (latest + count), reading pane shows the thread with expandable siblings. Full Gmail-style expand-in-place is deferred; grouping + single-thread view is the minimal bar. |
| 14 | Bulk actions (select → read/unread, star, move, trash) | **IN** | Checkbox column + action bar over the same flag/move procedures as single-item actions. |
| 15 | Keyboard shortcuts + help dialog | **IN** | j/k/Enter/u/e/s/r/a/f/c///x/Esc/? (§4.6); scoped handler ignores typing contexts. |
| 16 | Sync status + progress + last-synced | **IN** | `email_sync_state` + sync mutation + SSE progress events + Progress component in the sidebar (§6). |
| 17 | Unread counts (folder badges) | **IN** | DB count per folder; sidebar badges; new-mail SSE invalidates them. |
| 18 | Notifications hook | **IN (in-app)** | SSE `new-mail` → sidebar pill + list invalidation + optional in-page banner. OS push / `notification.ogg` **DEFERRED** to step 5 (PWA push decision pending; the ogg is currently the notifications panel's sound, TODO step-5 note). |
| 19 | Multiple mailboxes/accounts | **IN** (keep) | The MultiTabs client strip stays; everything below is per-credential. |
| 20 | Per-account signature | **IN** | `email_credentials.signature` column; settings textarea; appended to compose body (plain + html). Cheap, universally expected. |
| 21 | "Attach to order" ERP hook | **IN** (keep, no regression) | `EmailViewApi.tsx:95-119` flow preserved in the new reading pane (same procedures). |
| 22 | Dark mode / responsive / i18n en+pl / a11y | **IN** | Theme tokens exist; `useIsMobile` swap like chat; i18n parity test; §4.7. |
| 23 | Google OAuth (Gmail access) | **IN** (flag-gated) | §5. Optional, env-flagged, never live-tested. |
| 24 | Send via SMTP per credential (+ XOAUTH2 for Google) | **IN** | §4.4. |
| 25 | Server-side cron / IMAP IDLE realtime | **DEFERRED** | Start has no server-startup hook (demo-reseed had to hook `getSessionFromHeaders`, `packages/db/src/demo-reseed.ts:12-16`); IDLE holds a connection per mailbox and Gmail caps IDLE ≈ 29 min — a lifecycle project of its own. Client-driven interval + SSE covers the UX bar for v1. |
| 26 | Full two-way sync (server-side moves/deletes reflected in DB) | **DEFERRED (partial IN)** | Outbound commands (MOVE/STORE/DELETE/APPEND-Sent) are best-effort IN; inbound reconciliation (other clients changing the server) is a sync-conflict project — DB is the source of truth for UI state, recorded §3.2. |
| 27 | Offline support | **REJECTED** (v1) | Needs a service worker = step 5 PWA scope. The DB store makes offline *reading* nearly free later; nothing in v1 blocks it. |
| 28 | Schedule send / snooze / undo-send / send-later | **REJECTED** (v1) | Above the "minimal client" bar; queue + retry infra for little operator value. |
| 29 | Filters / rules / auto-labeling | **REJECTED** (v1) | Not minimal-client core; overlaps deferred labels. |
| 30 | Read receipts / typing / reactions | **REJECTED** | Email protocol carries none honestly; fake receipts are worse than none. |
| 31 | Block-remote-images privacy mode | **DEFERRED** | Sanitized render keeps `<img src>`; a proxy/rewrite layer is its own stage. Recorded. |
| 32 | BCC field | **DEFERRED** | `email_messages.to` is `varchar(255)` (legacy shape); a proper address table is the right home for cc/bcc together — deferred with it (§3.6). Compose v1 exposes To + Cc only if the column fits; decision: **To only in v1 UI**, Cc/Bcc with the address-table follow-up. (Recorded so the implementer does not widen the varchar ad hoc.) |
| 33 | List virtualization / infinite scroll | **IN** (impl detail) | ScrollArea + incremental fetch (cursor = `date,id`), not a virtualizer dependency — dataset size is an employee mailbox, not a webmail archive. |

Counts over the 33 rows: **IN 24 · DEFERRED 5 (rows 7, 25, 26, 31, 32) · REJECTED 4 (rows 27–30)**. Two rows carry a split verdict recorded in the rationale (18: in-app indicator IN, OS push DEFERRED to step 5; 26: outbound best-effort commands IN, inbound reconciliation DEFERRED).

## 3. Data model (area 2)

All changes are **additive** (new columns nullable/defaulted, new tables); existing rows keep working; no column is dropped or renamed — the single journal grows by one migration.

### 3.1 `email_messages` (features/email-message/src/schema.ts)

| Column | Type | Purpose |
|---|---|---|
| `seen` | `boolean notNull default false` | Read state; seeded from IMAP `\Seen` at sync; user toggles write it. |
| `starred` | `boolean notNull default false` | Flag; best-effort IMAP `\Flagged`. |
| `in_reply_to` | `varchar(255)` nullable | Threading ref (parsed header). |
| `message_references` | `text` nullable | Threading ref chain. Column named `message_references` because `references` is a SQL reserved word. |
| `thread_key` | `varchar(255)` nullable + index | Grouping key: first reference in `message_references` when present, else the message's own Message-ID, else the normalized subject (`Re:/Fw:/Od:/…` prefixes stripped, case-folded, trimmed). Computed at sync/transfer and on compose send. *(S15 closeout — folded in from S2, commit `cd82e92b`: the original literal rule here (`firstReference ?? normalizedSubject`) splits a thread's root from its replies — a reply keys on the root's Message-ID, but the root has no references and would key on its subject. The implemented chain (`features/email-message/src/threading.ts` → `deriveThreadKey`) is `firstReference ?? ownMessageId ?? normalizeSubject(subject)`, so root and reply compute the SAME key; `threading.test.ts` pins the agreement.)* |
| `uid_validity` | `integer` nullable | IMAP UIDVALIDITY of the mailbox at sync time — guards best-effort server ops against mailbox recreation (a stale UID must never MOVE/DELETE the wrong server message). |

Indexes (in the migration): `(mailbox, seen)`, `(mailbox, starred)`, `(thread_key)`, `(mailbox, date desc, id desc)` for list pagination; `(client_user, mailbox, message_uid)` unique partial where `message_uid is not null` to make sync idempotency a DB invariant (today it is a read-then-insert check, `transfer.ts:66-80` — the unique index closes the race; the insert catches the conflict and re-reads).

`snippet` and `has_attachment` are **not** stored: the list query derives the snippet with SQL `substring(text, 1, 240)` and `has_attachment` with an `EXISTS` over `email_messages_to_files` (indexed join) — no sync-time denormalization to keep correct.

### 3.2 Folder semantics (recorded decision)

`mailbox` is the single folder discriminator. Values: IMAP folder paths for synced mail (as today), plus DB-side system folders `Sent`, `Drafts`, `Trash`, `Archive`:

- **Sent:** inserted by the send pipeline with `mailbox='Sent'`, `client_user=<credential user>`, no uid; best-effort IMAP `APPEND` to the Sent special-use folder (failure logged, never fails the send).
- **Drafts:** DB-only in v1 (`mailbox='Drafts'`); server Drafts APPEND deferred with two-way sync.
- **Trash / Archive:** DB `mailbox` update + best-effort IMAP `MOVE` (guarded by `uid_validity` + uid) when the message has a uid and the target special-use folder exists on the server; permanent delete purges DB rows (+ join rows, FK order per the stage-D hygiene note) and best-effort IMAP `DELETE`+`EXPUNGE` for uid-bearing rows.
- **The DB is the source of truth for UI state.** Inbound reconciliation of server-side changes (deletes/moves done in other mail clients) is deferred (§2 row 26).

### 3.3 New table `email_sync_state` (features/email)

```ts
export const emailSyncStates = pgTable("email_sync_states", {
  id: serial("id").primaryKey(),
  emailCredentialsId: integer("email_credentials_id").notNull()
    .references(() => email_credentials.id, { onDelete: "cascade" }),
  mailbox: varchar("mailbox").notNull(),
  lastUid: integer("last_uid").notNull().default(0),
  uidValidity: integer("uid_validity"),
  status: varchar("status", { length: 16 }).notNull().default("idle"), // idle|syncing|error
  lastSyncedAt: timestamp("last_synced_at"),
  lastError: text("last_error"),
  ...metadata,
});
// unique index (email_credentials_id, mailbox)
```

One row per (credential, mailbox), upserted by the sync engine. `status` doubles as the client-visible sync indicator source (§6).

### 3.4 New table `email_oauth_tokens` (features/email) + credential columns

Tokens get their own table (NOT columns on `email_credentials`) because `getAllConfigs` hands credential rows to the browser (`router.ts:64-75`): a separate table makes "tokens never leave the server" structural instead of a serialization discipline.

```ts
export const emailOauthTokens = pgTable("email_oauth_tokens", {
  id: serial("id").primaryKey(),
  emailCredentialsId: integer("email_credentials_id").notNull()
    .references(() => email_credentials.id, { onDelete: "cascade" }),
  accessToken: text("access_token").notNull(),   // encrypted envelope, §5.4
  refreshToken: text("refresh_token"),           // encrypted envelope
  expiresAt: timestamp("expires_at"),
  ...metadata,
});
// unique index (email_credentials_id)
```

`email_credentials` gains: `auth_type varchar(16) notNull default 'password'` (`password|oauth2`), `smtp_host varchar(255)`, `smtp_port integer`, `smtp_secure boolean` (proper column names this time), `signature text`. The Google connect flow sets `auth_type='oauth2'`, `host='imap.gmail.com'`, `port=993`, `secure=true`, `smtp_host='smtp.gmail.com'`, `smtp_port=465`, `smtp_secure=true`, `user=<email from id_token>`.

### 3.5 Migration + secret stripping

- `packages/db/src/schema.ts` already re-exports both feature schemas (verified: it aggregates every feature); adding tables/columns needs no aggregation change. `pnpm db:generate` appends **`0003_<name>.sql`** + `meta/0003_snapshot.json` + `_journal.json` entry — same flow as `0002` (step-4 design §2.3). `pnpm db:migrate` applies.
- **Security fix (recorded deviation):** `email.getAllConfigs` and `settings.getAllMailCredentials` return `email_credentials` rows; the plan adds a serializer that omits `password` (and would omit nothing else — tokens live in their own table, unreachable by these queries). Any UI that needs "is a password set" reads a derived `hasPassword` boolean. Legacy leaked it; the modernization stops leaking it. Commit message calls this out.

### 3.6 Seed / demo additions

`packages/db/src/seed.ts` gains email content so the modern UI is rich offline (demo mode reseeds every 24 h, `demo-reseed.ts`):

- ~14 messages across `INBOX` (mix seen/unread, starred), `Sent`, `Drafts`, `Trash`, `Archive` for the seeded demo credential; one 4-message thread (real `In-Reply-To`/`References` chains); one long-HTML-body message (reuses the seed's long-text edge-case policy, `seed.ts:60-63`); the existing unix-0 `date` and negative `messageUid` rows kept; attachment rows via the existing `files`/join seeding.
- A second credential row (different `user`) so the MultiTabs strip shows two mailboxes in demo.
- Idempotency proof unchanged: same counts on re-run (truncate+insert, `seed.ts:11-27`).

### 3.7 Index design summary

List query shape is `(client_user via credential join) + mailbox [+ seen/starred filters] ORDER BY date DESC, id DESC LIMIT n` with keyset pagination — hence `(mailbox, date desc, id desc)`; thread grouping hits `(thread_key)`; unread badges hit `(mailbox, seen)`. All created in the `0003` migration.

## 4. GUI direction (area 3)

### 4.1 Layout — three panes inside the existing route tree

```
┌ Sidebar ─        ┌ List pane ────────┐┌ Reading pane ────────────┐
│ accounts strip   │ toolbar: search   ││ action bar: reply ★ arch │
│ (MultiTabs)      │  filters sync ⚙   ││ header card (avatar,     │
│ Inbox (3)        │ rows: ★ ☐ av      ││  from/to/cc chips, date) │
│ Starred          │  subject — snippet││ sanitized HTML body      │
│ Sent (2)         │  date  📎          ││ attachment grid          │
│ Drafts           │  thread badge ⌄   ││ thread siblings (expand) │
│ Archive          │ (infinite scroll) ││ attach-to-order button   │
│ Trash            │ bulk bar (fixed   ││ (existing ERP hook)      │
│ ─ IMAP folders ─ │   bottom when ≥1) │└──────────────────────────┘
│  sync status+btn │                   │   compose overlay (§4.4)
└──────────────────┴───────────────────┴──────────────────────────
```

- **Routing stays as-is:** `/erp/email` redirect/empty state, `/erp/email/$user` picker, `/erp/email/$user/$mailbox` (list; desktop shows the empty reading-pane placeholder, chat-style), `/erp/email/$user/$mailbox/$uid` (list + reading side by side). Dash-encoded mailbox quirk kept (`$mailbox/index.tsx:59`). Deep links keep working for share/refresh.
- **Height:** page fills `100dvh - 3.5rem` like chat (`ChatPage.tsx:1-6`); panes scroll internally (`ScrollArea`), the document does not.
- **Mobile (`useIsMobile`):** sidebar collapses into a Sheet/dropdown; list ↔ reading swap with a back button (chat pattern); compose becomes a full-screen Sheet.

### 4.2 "Super fancy" within the current design language

Fancy = density and polish, not a new theme: avatar initials with per-account gradient tint (the email gradient `#E8590C→#F08C00`, `navigationData.tsx:54`, reused for the compose/send accent), unread rows bold + accent dot, starred rows amber star fill, thread chevrons, hover-revealed row actions (star/trash/archive, `child-hover` variant exists, `styles.css:9`), sticky list toolbar, animated bulk-action bar (the `--animate-show` token, `styles.css:18`), skeleton rows while loading (`Skeleton`), and the existing white-card/dark-stone-800 surfaces. All colors come from the existing oklch tokens (`styles.css:95-164`) so dark mode is free; no new CSS variables.

### 4.3 Component source decision (app-local `@/components/ui`, NOT `@bluevoid/ui`)

Verified today: `apps/web` has **zero** `@bluevoid/ui` imports (grep over `apps/web/src` + `package.json`), and `styles.css` imports `shadcn/tailwind.css` rather than `@bluevoid/ui/theme.css` — the app's 46 app-local primitives (`apps/web/src/components/ui/`) are the only dialect in the shipped UI; `@bluevoid/ui` is consumed only by `packages/test-pages`. Adopting the library for the email surface now would put two component dialects (different theming entry, slightly different APIs) in one screen and split the repo into "email pages" and "the rest" for the duration of step 6. **Decision:** build the email GUI from the existing app-local primitives — everything needed is present locally (Avatar, Badge, Checkbox, ScrollArea, Tooltip, DropdownMenu, ContextMenu, Dialog, Sheet, Tabs, Skeleton, Progress, Toggle, Command, Table, Select, Popover, HoverCard). New email-specific pieces (row, action bar, compose editor) live in `apps/web/src/page-components/erp/email/` like every other page component, so **6.5's sweep finds them where it finds everything else** and reconciles app-local vs `@bluevoid/ui` repo-wide in one pass. The sweep's scope note in TODO.md ("incl. live chat and the modernized email UI") then describes exactly this surface.

### 4.4 Compose

Overlay, not a route (recorded): compose state is transient, needs no URL, and a route would add back-button/draft-routing semantics for no user value; chat's route-per-selection precedent is about *selections*, which email does keep in the URL.

- Desktop: centered `Dialog`, `max-w-4xl`, editor ≥ 40 vh. Mobile: full-screen `Sheet`.
- Editor: a new `EmailComposeEditor` in `page-components/erp/email/` using the **same tiptap extension set and toolbar control table pattern** as `EditableRichTextSSR.tsx:54-229,255-264` (StarterKit+Underline+Link+Superscript+Subscript+Highlight+TextAlign; the 25-control grouped button row), but standalone (no `Editable` context — that API's focus/submit semantics don't fit a compose surface; recording the deviation instead of contorting `EditableRichTextSSR`).
- Fields: To (validated addresses), subject, body (editor), attachments (upload via `POST /api/upload`, chips with size + remove), signature appended from the credential. Send → §S6 pipeline; the client also computes the plain-text alternative by stripping tags (turndown pattern, `EditableRichTextSSR.tsx:231`).
- Reply/reply-all/forward prefill: subject `Re:`/`Fwd:` (localized prefix list in i18n), body quote block (collapsed `<blockquote>` of the sanitized original), `In-Reply-To`/`References` carried into the new row's thread columns.
- Drafts: debounced autosave (2 s) + on close; draft rows are `email_messages` with `mailbox='Drafts'`; opening a draft restores fields; sending deletes the draft row.

### 4.5 States

Empty: per-folder empty states (icon + one line + compose CTA), "no emails configured" keeps the existing `Workspace` state (`routes/erp/email/index.tsx`), no-credential CTA links to settings. Loading: skeleton rows/panes. Error: inline error card per pane with retry (sync errors surface `sync_state.last_error`); ClamAV-infected keeps the existing `email_contains_viruses` message. The pending-vs-loaded guard discipline from stage D (loading interstitial before `notFound()`, `$mailbox/index.tsx:79-93`) is kept.

### 4.6 Keyboard shortcuts

Scoped `keydown` on the email page, ignored while a typing context (`input/textarea/[contenteditable]`) or an open dialog has focus: `j/k` move, `Enter` open, `u` back to list, `x` toggle select, `e` archive, `s` star, `#` trash, `r` reply, `a` reply-all, `f` forward, `c` compose, `/` focus search, `Esc` clear selection/close, `?` help dialog (shortcut table, i18n). Roving `tabindex` on the list (listbox/option semantics) so keyboard and screen readers share one focus model.

### 4.7 i18n, a11y, responsive

- New nested namespace `emailClient` in `packages/i18n/src/locales/{en,pl}.json` (chat precedent, `en.json:176-`): ~70 keys — folders, actions, compose fields, sync phrases, shortcut labels, empty/error states, thread/count plurals. The parity test (`i18n.test.ts`) enforces en/pl structural identity; both languages ship in the same commit as the UI that uses them.
- A11y: listbox semantics + roving focus (§4.6), `aria-live="polite"` region announcing sync progress and new-mail counts, accessible names on every icon button, focus trap + restore in compose/help dialogs, color contrast from tokens in both themes, star/unread never conveyed by color alone (icon + weight change).
- Responsive per §4.1; `useIsMobile` drives the swaps (same hook chat uses).

## 5. Google OAuth (area 4)

### 5.1 Flag and env

New optional vars in `apps/web/src/server/env.ts` (same optional-parsing contract, `env.ts:31-34`): `EMAIL_GOOGLE_OAUTH` (`"true"`/`"1"`, default off — same parsing as `DEMO`, `env.ts:64`), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. The flag reaches the client through the existing loader pattern (`getClientConfig`, `apps/web/src/server/config.ts` — the `config.demo` precedent, `routes/erp/settings/email-credentials.tsx:16`): new boolean `config.googleOAuthEnabled`, true only when flag **and** both client vars are present. With the flag off: no settings button, the callback route 404s/redirects with an error, and the oauth procedures refuse (`FORBIDDEN`) — three independent gates, each unit-tested.

### 5.2 Transport choice: XOAUTH2 over imapflow, NOT the Gmail API

Verified §1.4: imapflow 1.0.164 already performs SASL XOAUTH2/OAUTHBEARER when given `auth.accessToken`. The Gmail API (REST) would mean a second mail stack (message list/get/attachments models, pagination, quota, a client library or hand-rolled REST), duplicating everything `features/email/imap/*` already does, for zero v1 feature gain. **Decision: XOAUTH2 against `imap.gmail.com:993` and SMTP XOAUTH2 against `smtp.gmail.com:465` through the existing pipeline.** No `googleapis`/`google-auth-library` dependency is added; token exchange is `fetch` to `https://oauth2.googleapis.com/token` (authorization_code and refresh_token grants).

Scopes requested: `https://www.googleapis.com/auth/gmail.modify` + `.../gmail.send` + `openid email profile` (modify covers IMAP read/write incl. trash; send covers SMTP; openid/email yields the address for the credential's `user` field — the id_token payload is decoded without signature verification **only** to prefill a display field; auth correctness comes from the token itself, recorded). Permanent server-side delete may want the full `https://mail.google.com/` scope later; DB-side delete is source of truth anyway (§3.2), so v1 does not chase it.

### 5.3 Flow

1. Settings page "Connect Google" (flag-gated) → server route `GET /api/email/google/start`: builds the consent URL (client_id, redirect `<BETTER_AUTH_URL>/api/email/google/callback`, scopes, `access_type=offline`, `prompt=consent`), stores a random `state` in a short-lived httpOnly cookie (CSRF), 302s to Google.
2. Callback route verifies `state`, exchanges the code (`fetch`, form body `grant_type=authorization_code`), decrypts nothing yet — writes/updates `email_oauth_tokens` encrypted (§5.4), upserts the credential row (§3.4), sets `auth_type='oauth2'`, clears the state cookie, 302s to settings with a success toast.
3. Runtime use: `getAccessToken(credentialId)` — returns the stored token while `expiresAt - 60 s` is in the future, else refreshes (refresh_token grant) and persists the rotated pair; serialized per credential by an in-process promise mutex (same singleton pattern as the chat registry, `features/chat/src/registry.ts`). The IMAP client factory and the nodemailer transport both ask this function; imapflow receives `auth.accessToken` (`router.ts:50-61` change), nodemailer receives `{ type: "OAuth2", user, accessToken, clientId, clientSecret }`.
4. The cache-filename path needs no change: `resolveEmailCacheFileName` already hashes `accessToken` when present (`imap/utils.ts:33-38`).

### 5.4 Token storage (encrypted at rest)

AES-256-GCM envelope `v1.<iv>.<tag>.<ciphertext>` (base64 parts) in `email_oauth_tokens.access_token/refresh_token`; key = `scryptSync(BETTER_AUTH_SECRET, "bluevoid/email-oauth-token", 32)` — derived, so no new secret is required, and rotating `BETTER_AUTH_SECRET` invalidates tokens (acceptable: they are re-obtainable by one consent click; recorded). New module `features/email/src/oauth/crypto.ts` (encrypt/decrypt + unit tests: round-trip, tamper detection via GCM tag, wrong-key failure). Access tokens live ~1 h and refresh rotates them; the plaintext never persists and never leaves the server (the tokens table is not exported through any router).

### 5.5 Verification without a Google account (ban-risk bar)

The operator's rule — **never live-test** — is enforced by design, not by discipline:

- **Mocked exchange/refresh:** vitest with `fetch` stubbed (vi.stubGlobal) asserts the exact request URL/form body/headers and parses canned token responses; no socket is ever opened (the test fails loudly if a real fetch escapes the stub).
- **Flag-off gates:** procedure calls with the flag off return `FORBIDDEN`; `getClientConfig` reports false; the settings component renders no button (component test or route-level assertion).
- **Fake-IMAP XOAUTH2:** the existing in-test fake server (`imap.test.ts`) is extended to advertise `AUTH=XOAUTH2`; the test drives `createImapClient` with an oauth2 credential and asserts the wire shows `AUTHENTICATE XOAUTH2 <base64>` whose decoded SASL matches `user=<u>\x01auth=Bearer <mock>\x01\x01` (the fixture precedent already proves imapflow parses this server's replies, stage-D report §decisions 3-4).
- **Crypto unit tests** (§5.4). No test in the repo may contain a real client secret; CI-less but the battery runs on every stage.
- **Operator manual steps (documented in the settings page help text + commit):** create a Google Cloud project, enable the Gmail API, configure the OAuth consent screen (External, add self as test user), create an OAuth client ID (Web application) with redirect URI `<app-origin>/api/email/google/callback`, set `EMAIL_GOOGLE_OAUTH=true` + client id/secret, restart, click Connect. Nothing in this plan performs any of those calls.

## 6. Sync (area 5)

### 6.1 Sync engine (`features/email/src/imap/sync.ts`)

`syncMailbox(client, credentialId, mailbox)` — new module beside `transfer.ts`:

1. Upsert `email_sync_states` row → `status='syncing'`, broadcast `sync-start`.
2. Open the mailbox; read `STATUS` (exists, uidNext, uidValidity); if the stored `uidValidity` differs, reset `lastUid=0` and resync everything idempotently (the unique index §3.1 makes re-inserts no-ops).
3. `UID SEARCH <lastUid+1>:*` → new uids; for each (chunked, progress broadcast per chunk): fetch `FLAGS`+envelope, then reuse `transferEmailToDbByUId` for body/attachments (already idempotent and ClamAV-gated), and write `seen` from `\Seen`, `uid_validity`, thread columns (parsed `In-Reply-To`/`References` + normalized subject) — `transfer.ts` gains these columns in its insert (additive).
4. Update `lastUid`, `status='idle'`, `lastSyncedAt`; broadcast `sync-done` and one `new-mail` event per inserted message (tracked envelope, §6.2).
5. Errors: `status='error'` + `last_error`, broadcast `sync-error`; the client shows the retry card (§4.5).

Concurrency: an in-process per-(credential,mailbox) promise mutex (registry pattern) so double-clicks/two tabs cannot interleave; a second caller joins the running promise.

### 6.2 Triggers and live push

- **Manual:** sidebar sync button → `email.sync` mutation (input: credentialId, mailbox). Always available; disabled while `status='syncing'`.
- **Interval:** while the email page is mounted, a `email.syncStatus` query with `refetchInterval: 60_000`; when idle and `lastSyncedAt` older than ~55 s the page fires the sync mutation (client-driven, zero server scheduling). Page unmount stops it.
- **SSE push:** `email.events.subscribe` subscription (input `{ credentialId? }`) on the step-4 transport — async generator with presence-free fan-out like chat (`features/chat/src/router.ts:556-601`): `new-mail` events carry `tracked(messageId, …)` so `Last-Event-ID` resume replays missed mail after a reconnect; progress/error/status events ride untracked (lists eventually consistent — same doctrine as chat §4). Client hook `useEmailEvents` mirrors `useChatEvents` (one subscription per mounted email page; reconciles react-query cache: list/counts invalidation on new-mail, status cache on sync events; connection state for a subtle "reconnecting" hint).
- **No server cron, no IDLE** — recorded (§2 row 25). The demo environment has no IMAP server at all: sync against the seeded demo credential fails into the error state gracefully (fixture precedent: stage-D captured pages against the fake server; the plan's GUI stages capture against the same fixture, and the DB-backed list renders seeded mail without any server).

### 6.3 Unread counts and notifications

Counts are DB queries (`count where mailbox + !seen` per folder) served by `email.folderCounts`; invalidated by the new-mail SSE event and by flag mutations (optimistic update + reconcile, chat doctrine). In-app notification surface per §2 row 18.

## 7. Implementation staging (area 6)

Fifteen sequential stages (the operator's "one per function"), each self-contained: lands with battery green (`pnpm typecheck && pnpm lint && pnpm test && pnpm build` at repo root, Node 22), commits + pushes to `new_2026`. Verification convention throughout: offline unit tests in the feature package (fake IMAP / fake transport / stubbed fetch / DB tests that skip without `DATABASE_URL`, `imap.test.ts` header precedent); GUI stages add dev-server evidence + blog screenshots per `/home/tyfon/ERP_ARTIFACTS/INSTRUCTIONS.md` (`step6-email-*-final.png`).

| # | Stage | Scope (function) | Touches | Schema | UI | i18n | Proof | Depends |
|---|---|---|---|---|---|---|---|---|
| S1 | Data model | columns/tables/indexes of §3 + migration `0003` + seed email content (§3.6) | `features/email/src/schema.ts`, `features/email-message/src/schema.ts`, `packages/db/src/seed.ts` (+test) | **0003** migration | – | – | `db:generate`+`db:migrate` clean; seed idempotency test (same counts twice); schema test | – |
| S2 | Inbox read API | DB-backed `email.list` (filters folder/seen/starred/query, keyset pagination, snippet+hasAttachment), `email.getMessage`, `email.folderCounts`, `email.search`; thread columns filled in `transfer.ts` insert; `getAllConfigs` secret stripping (§3.5) | `features/email-message/src/{router,service}.ts`, `features/email/src/router.ts`, `imap/transfer.ts` | – | – | – | offline unit tests (createCaller, DB-skip convention); wire check script output in commit | S1 |
| S3 | Flags + bulk | `email.setSeen`, `email.setStarred`, `email.bulkAction(ids, op)` (seen/unseen/star/unstar/trash/move) + best-effort IMAP STORE/MOVE guarded by uid_validity | `features/email-message/src/router.ts`, new `features/email/src/imap/flags.ts` | – | – | – | unit tests (DB-skip) + fake-IMAP test asserting STORE/MOVE wire + uid_validity guard | S2 |
| S4 | Folders | `email.moveMessage(id, folder)` (Archive/Trash/Sent/IMAP path), `email.permanentDelete(ids)`, `email.restore(id)`; folder creation for missing special-use (best-effort CREATE) | same as S3 + `imap/move.ts` | – | – | – | fake-IMAP wire tests; DB-skip CRUD tests | S3 |
| S5 | Threading | `threadKey` normalization module + unit tests; `email.thread(key)` sibling query; list groups threads (latest + count) | `features/email-message/src/{service,router}.ts`, new `threading.ts` | – | – | – | normalization unit tests (Re:/Fw:/Od:/case/whitespace); thread query test | S2 |
| S6 | Send | `features/email/src/smtp.ts`: transport per credential (smtp_* cols) with `EMAIL_SERVER_*` fallback; `email.send` (builds raw from html+text+attachments-by-file-id, inserts Sent row, best-effort APPEND); XOAUTH2 auth hook for oauth2 creds (§5.3 step 3 consumer side) | new `features/email/src/smtp.ts`, `features/email/src/router.ts`, `features/email/package.json` (+nodemailer 10.6.8) | – | – | – | unit tests with an injected fake transport factory (asserts recipients/headers/attachments); fallback-path test; no network | S1 |
| S7 | Drafts | `email.saveDraft` (upsert by id, mailbox='Drafts'), `email.listDrafts`, `email.discardDraft`; send consumes+deletes draft | `features/email-message/src/router.ts` | – | – | – | DB-skip unit tests (upsert semantics, autosave overwrite) | S6 |
| S8 | Compose attachments | wire `files` rows into send (S6) + into sent-row join rows; image preview reuse for sent image attachments | `features/email/src/smtp.ts`, router | – | – | – | unit test: send with 2 file ids attaches both buffers; join rows created | S6 |
| S9 | Sync engine | `imap/sync.ts` (§6.1) + `email.sync` + `email.syncStatus` + sync_state upsert + mutex; `transfer.ts` seen/thread/uid_validity capture | new `features/email/src/imap/sync.ts`, `features/email/src/router.ts`, `imap.test.ts` (fake-server extension: STATUS, UID SEARCH range, FETCH FLAGS) | – | – | – | fake-IMAP offline tests: incremental sync inserts only new uids; validity reset; error path sets status | S2 |
| S10 | Live events | `email.events.subscribe` + fan-out registry in `features/email` (chat pattern) + `useEmailEvents` client hook | new `features/email/src/{registry,events}.ts`, `apps/web/src/page-components/erp/email/useEmailEvents.ts` | – | – | – | integration test mirroring `chat/events.integration.test.ts` (tracked ids, resume replay, authz) | S9 |
| S11 | Google OAuth backend | env vars + `getClientConfig` flag + `oauth/{crypto,google}.ts` (exchange/refresh, mocked fetch) + `email_oauth_tokens` wiring + `getAccessToken` mutex + callback/start routes + flag-gated procedures | `apps/web/src/server/env.ts`, `config.ts`, new routes `api/email/google/{start,$callback?}`, `features/email/src/oauth/*` | uses S1 table | – | – | mocked-fetch unit tests (request shape + response parse); flag-off FORBIDDEN tests; crypto tests; fake-IMAP XOAUTH2 wire test (§5.5) | S1, S6 |
| S12 | GUI foundation | three-pane shell + sidebar (folders/counts/starred) + list pane (rich rows, selection, infinite scroll, empty/loading/error) + reading pane (header/body/attachments/attach-to-order kept) + routing + dark + responsive + `emailClient` i18n keys (batch 1) | `apps/web/src/routes/erp/email/*`, `page-components/erp/email/*` (new EmailSidebar/EmailListPane/EmailReadingPane), locales | – | **yes** | en+pl | typecheck/lint/build; dev-run evidence; screenshots `step6-email-{inbox,reading}-{final}.png` vs the fake IMAP + seed | S2,S3,S5 |
| S13 | GUI compose | compose overlay + editor + attachments + drafts list + reply/reply-all/forward prefill + signature + i18n batch 2 | new `EmailCompose.tsx`, `EmailComposeEditor.tsx` in page-components | – | **yes** | en+pl | dev-run evidence; screenshots `step6-email-compose-final.png` | S6,S7,S8,S12 |
| S14 | GUI interactions | bulk bar, keyboard shortcuts + help dialog, star/unread toggles, thread expand UI, sync button/progress/last-synced, new-mail pill + aria-live | page-components + route wiring | – | **yes** | en+pl | dev-run evidence; screenshots `step6-email-{bulk,sync,shortcuts}-final.png` | S10,S12 |
| S15 | Settings + OAuth GUI + closeout | credential form gains smtp fields + signature + Google Connect button (flag-gated) + tokens never rendered; a11y pass; i18n parity final; TODO 6.4 checkbox when 6.4 lands (not here) | `page-components/erp/settings/EmailCredentialsPage.tsx`, locales | – | **yes** | en+pl | dev-run evidence; screenshots `step6-email-credentials-final.png`; battery green | S11,S12 |

Ordering rationale: S1 is pure schema (everything else reads it); S2–S8 are server functions in dependency order (read → flags → folders → threads → send → drafts → attachments) so each is provable without UI; S9–S11 isolate the two risky subsystems (sync + OAuth) behind tiny surfaces, exactly as step 4 staged the transport (step-4 design §8); S12–S15 are UI over proven APIs, foundation first so later UI stages never debug data and layout at once. Merge allowance for the orchestrator: S3+S4 and S7+S8 may merge if dispatch budget is tight; no stage may be reordered across the API/UI boundary.

## 8. Risks and open questions (area 7) — defaults recorded

| # | Risk / question | Default decision |
|---|---|---|
| 1 | Google ban risk if OAuth is exercised live | Never tested live (§5.5); operator performs the one manual consent later; all code paths mocked/flag-gated. |
| 2 | No IMAP server in the dev/test environment | Every server-side proof runs offline: fake-IMAP fixture (extended), fake transport, stubbed fetch, DB-skip tests; GUI captures against the fake server as stage D did. |
| 3 | SMTP credentials absent for non-Gmail credentials | Fallback to app-level `EMAIL_SERVER_*` when set; otherwise `send` fails with a clear PRECONDITION_FAILED and the compose UI shows an actionable error linking to settings (i18n). |
| 4 | DB-vs-server divergence (moves/deletes in other clients) | DB source of truth; outbound best-effort only; inbound reconciliation deferred (§3.2). Users of one client see consistent state. |
| 5 | `email_messages.to/from` varchar(255) overflow on long address lists | Kept as-is in v1 (legacy shape); proper address table (cc/bcc, display names) recorded as follow-up; compose v1 is To-only (§2 row 32). |
| 6 | Migration on an existing populated DB | Additive-only + defaults; no rewrite of existing rows; the unique partial index may conflict if duplicate (client_user, mailbox, message_uid) rows exist today — migration pre-checks and, on conflict, keeps the lowest id (recorded in the migration SQL comment). |
| 7 | ClamAV cost on bulk sync | Unchanged gate (`isClamEnabled()`); sync reuses `transfer.ts` so the gate applies per message as today. |
| 8 | nodemailer version skew (root 6.9.14 for better-auth vs apps/web 10.6.8) | `features/email` pins **10.6.8** to match apps/web (the version actually used for transport creation today); root's 6.9.14 stays for better-auth. |
| 9 | Keyboard shortcuts hijacking typing | Handler ignores events from input/textarea/contenteditable/open dialogs (§4.6); help dialog lists every binding. |
| 10 | 6.5 sweep vs this GUI's components | Email GUI uses app-local primitives and page-components layout (§4.3), so the sweep treats it like every other page; no rework expected beyond the sweep's normal pass. |
| 11 | 6.6 guide accuracy | Guide is written last (TODO order) and this doc names the final surface: routes, panes, shortcuts, sync affordances (§4, §6) — the guide describes exactly what ships. |
| 12 | Open: should `oldSearch`/live procedures be deleted? | Kept mounted (compat + stage-D fidelity); the new UI ignores them. Removal is a separate cleanup decision for the operator, not a blocker. |

## 9. Verification of this planning stage

- Doc committed + pushed to `new_2026` in the same commit that checks TODO 6.3 (precedent: `7c72e0e2` checked the step-4 design box in one docs commit).
- All seven areas covered: §2 (inventory), §3 (data model), §4 (GUI), §5 (OAuth), §6 (sync), §7 (staging), §8 (risks).
- Every current-stack claim carries a file:line or dist cite (§1); the two dist-level facts load-bearing for OAuth were verified in the installed imapflow 1.0.164 sources (§1.4, §5.2).
- Docs-only change: root battery (`typecheck`/`lint`/`test`/`build`) run green at this HEAD as the stage's proof; no runtime behavior changed.
- TODO.md: 6.3 checked; 6.4–6.6 untouched.