// Seed script for manual testing + demo mode (TODO 6.1, step 6 stage 1).
//
// Populates VARIED, coherent mock data across every feature domain so the
// operator can open the app and click through real screens without
// hand-seeding anything. Stage 6.2 (demo mode) re-invokes `seedDatabase()`
// programmatically every 24h — this module is the API it builds on; the
// CLI wrapper lives in ./seed-cli.ts.
//
// ── Design decisions (recorded per the stage kickoff) ─────────────────────
//
// 1. IDEMPOTENCY: truncate-then-insert for the 21 feature tables (the 19
//    legacy ones + the step-6.4 S1 email tables), upsert for `user`.
//    Chosen over upsert-everything because:
//    - demo mode re-seeds every 24h and must land on a PRISTINE dataset —
//      upserting serial-keyed rows would accumulate orphans (chat messages,
//      join rows) nobody asked for;
//    - "same counts on re-run" (the kickoff's idempotency proof) is then
//      true by construction, RESTART IDENTITY included;
//    - the step-2 verification fixtures (Koszulka, Zamówienie testowe 1…)
//      are replaced, not merged — they were verification scaffolding, not
//      protected data. Names/shapes they established (user ids, expense
//      "Szablon: zwrot kosztów", global-property names) are carried over
//      for screenshot continuity.
//    TRUNCATE … RESTART IDENTITY (no CASCADE) is used deliberately: no
//    table outside the truncated set references a feature table (checked
//    against the schema: only auth tables reference `user`, and `user` is
//    NOT truncated; the S1 tables `email_sync_states`/`email_oauth_tokens`
//    reference `email_credentials` and joined the set in S1b for exactly
//    this reason — a plain TRUNCATE fails loudly if the invariant ever
//    stops holding, and CASCADE would silently widen the blast radius).
//
// 2. AUTH INTERPLAY (flagged for stage 6.2): `user`, `account`, `session`
//    and `verification` are NEVER truncated or deleted. Seeded users are
//    upserted by their stable ids (the `seed-*-user` convention the dev
//    database already uses), so existing Better Auth sessions survive a
//    re-seed — the 24h demo reseed cannot log anyone out, and nothing here
//    touches `session.expiresAt`. No sessions, accounts or verification
//    rows are created either (the app's own sign-in flows create what
//    they need).
//
// 3. PRODUCTION GUARD: the seed refuses to run unless the DATABASE_URL
//    host is a known local-development host (localhost / 127.0.0.1 / ::1,
//    or no host at all = unix socket) — or the caller passes
//    `{ force: true }` / the CLI `--force` flag. See `assertSeedAllowed`.
//    The throwaway-container test pattern (127.0.0.1:<port>) stays
//    friction-free; a remote host must be opted into explicitly.
//
// 4. NO REAL CREDENTIALS: email credentials use the reserved `.invalid`
//    TLD (RFC 2606) and an obviously fake password string. The seeded
//    `noreply@shirterp.eu` user is the codebase's historic fixed DEMO-mode
//    address (it was the single demo login before TODO error fixing 3) —
//    kept seeded with a non-normal role for continuity. The demo page now
//    offers per-role logins instead (see DEMO_LOGIN_USERS below); the
//    employee/manager accounts it uses are the seeded users here.
//
// 5. DYNAMIC DATES: order completion/admission dates are computed
//    relative to the seed run's UTC date, so the calendar always has
//    current-month content after a daily reseed. Counts — the idempotency
//    proof — are unaffected (same every run).
//
// ── Edge cases (TODO 6.1) ─────────────────────────────────────────────────
//
// - VERY LONG TEXTS: product description, customer notes (HTML), order
//   notes (varchar(255)-capped — the schema limit is itself recorded),
//   chat message bodies, email html/text/textAsHtml, a 255-char street
//   name. All deterministic (no randomness).
// - UNIX-0 DATES (1970-01-01): every date/datetime column that can hold
//   one — orders.dateOfCompletion/dateOfAdmission (two orders),
//   email_messages.date, one `email_sync_states` row's metadata audit
//   (S1b), and metadata created_at/updated_at on one row of every
//   metadata-bearing feature table plus the seeded users. The auth
//   tables' timestamps are deliberately untouched (decision 2).
// - NEGATIVE NUMBERS: products.unit_price (-25.00), expenses.cost
//   (-49.99) + a negative expenseData amount, orders.price ("-199.99",
//   varchar) + orders.workTime (-2.5), files.size (-1),
//   email_messages.messageUid (-5 — kept in S1b), and a negative numeric
//   spreadsheet cell. Inapplicable recorded in the stage report: no
//   quantity column exists anywhere in the schema; email_credentials.port
//   was left positive (a port is not a price/quantity/amount); S1b
//   reviewed the new email columns and found no further negatives
//   applicable (a negative `uid_validity` would be an incoherent guard
//   value — every seeded uid-bearing row shares one positive value).
//
// ── Step 6.4 S1b (email modernization seed half, plan §3.6) ───────────────
//
// The seed populates the S1 email schema (commit 990f6814) with coherent
// demo content: seen/unread + starred mixes, threading columns computed
// with the CANONICAL derivation (@bluevoid/email-message/threading — the
// same module transfer.ts and later stages use, so seeded thread keys are
// consistent by construction), one 4-message thread with real
// In-Reply-To/References chains, Sent/Drafts/Trash/Archive folders,
// per-credential SMTP/signature fields, and `email_sync_states` rows at a
// coherent resting point (idle, lastUid at the newest seeded uid).
// `email_oauth_tokens` stays EMPTY by design: tokens are written only by
// the S11 Google flow, encrypted (§5.4) — a seeded plaintext row would
// contradict the at-rest contract. Decisions recorded in
// /home/tyfon/ERP_ARTIFACTS/step6-email-s1b-report.md + commit bodies.

import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import {
  deriveThreadKey,
  type ThreadKeyInput,
} from "@bluevoid/email-message/threading";
import type { UniversalMatrix } from "@bluevoid/spreadsheet/schema";

import {
  addresses,
  chatConversationParticipants,
  chatConversations,
  chatMessages,
  customers,
  emailSyncStates,
  email_credentials,
  email_credentials_to_users,
  email_messages,
  email_messages_to_files,
  expenses,
  files,
  global_properties,
  orders,
  orders_to_email_messages,
  orders_to_files,
  orders_to_products,
  orders_to_users,
  products,
  spreadsheets,
  users,
  type UserRole,
} from "./schema";
import { getDb, type DB } from "./index";

// The transaction handle drizzle hands to the seed's transaction callback.
type SeedTransaction = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** 1970-01-01T00:00:00Z — the kickoff's Unix-0 edge value (timestamps). */
const EPOCH_TIMESTAMP = new Date(0);
/** Same instant for `date` columns (calendar days, no timezone concept). */
const EPOCH_DATE = "1970-01-01";

/**
 * The tables the seed owns (truncate + re-insert). Deliberately excludes
 * the four auth tables (`user`, `account`, `session`, `verification`) —
 * see decision 2 in the header. Order is irrelevant (single TRUNCATE
 * statement); the list doubles as documentation of the seed's surface.
 * The S1b additions (`email_sync_states`, `email_oauth_tokens`) are here
 * for two reasons: reseed must reset them like every other table (a
 * stale sync row from a previous demo day is exactly the mutation the
 * pristine-dataset rule exists for), and they FK-reference
 * `email_credentials`, so leaving them out would break the plain
 * TRUNCATE (decision 1).
 */
const SEED_FEATURE_TABLES = [
  "addresses",
  "customers",
  "products",
  "orders",
  "orders_to_files",
  "orders_to_products",
  "orders_to_users",
  "orders_to_email_messages",
  "spreadsheets",
  "files",
  "expenses",
  "global_properties",
  "email_credentials",
  "email_credentials_to_users",
  "email_messages",
  "email_messages_to_files",
  "email_sync_states",
  "email_oauth_tokens",
  "chat_conversations",
  "chat_conversation_participants",
  "chat_messages",
] as const;

/** Every table the post-seed count report covers (feature + auth). */
const COUNTED_TABLES: readonly string[] = [
  ...SEED_FEATURE_TABLES,
  "user",
  "account",
  "session",
  "verification",
];

/**
 * The seeded users — ids follow the dev database's established
 * `seed-*-user` convention (prior stage captures reference them, and the
 * sessions of prior captures keep resolving after a re-seed). Covers all
 * four roleEnum values so role gating is manually testable:
 * admin/manager → full + manager-gated pages; employee → the normal ERP
 * surface; normal → the waitlist denial (no session, redirected pages);
 * seed-demo-user → the DEMO-flag fixed email (decision 4).
 */
export const SEED_USERS = [
  {
    id: "seed-admin-user",
    name: "Admin Demo",
    email: "admin@example.com",
    role: "admin",
    emailVerified: true,
  },
  {
    id: "seed-manager-user",
    name: "Manager Demo",
    email: "manager@example.com",
    role: "manager",
    emailVerified: true,
  },
  {
    id: "seed-manager-2-user",
    name: "Backup Manager",
    email: "backup@example.com",
    role: "manager",
    emailVerified: true,
  },
  {
    id: "seed-employee-user",
    name: "Employee Demo",
    email: "employee@example.com",
    role: "employee",
    emailVerified: true,
  },
  {
    id: "seed-employee-2-user",
    name: "Staff Member",
    email: "staff@example.com",
    role: "employee",
    emailVerified: true,
  },
  {
    id: "seed-normal-user",
    name: "Waitlist User",
    email: "normal@example.com",
    role: "normal",
    emailVerified: false,
  },
  {
    id: "seed-demo-user",
    name: "Demo User",
    email: "noreply@shirterp.eu",
    role: "admin",
    emailVerified: true,
  },
] as const;

// ── Demo logins (TODO error fixing 3: one per login-capable role) ───────────
//
// The demo sign-in page (apps/web SigninPage) offers one button per entry
// returned by `buildDemoLoginOptions`, reusing the existing fixed-token
// magic-link flow (the email rides in the verification value, so the same
// fixed-token verify URL signs in whichever account was just requested).
//
// Two roles are deliberately absent from the static list:
// - "normal" — the role gate (apps/web src/server/auth.ts) denies it a
//   session by design (the waitlist), so a demo login as "normal" could
//   never log in. Offering it would be a button that always fails.
// - "admin" — offered ONLY when DEMO_ADMIN names an address, per the TODO
//   ("except admin, but allow login as admin if env DEMO_ADMIN is set").
//   `buildDemoLoginOptions` appends it; `ensureDemoAdminUser` provisions
//   the account.
//
// The employee/manager emails match SEED_USERS (the seed creates those
// users with those roles); `seed.test.ts` asserts they stay in sync.

export interface DemoLogin {
  role: UserRole;
  /** The demo page's button label. */
  name: string;
  /** The account's email — the magic-link sign-in target. */
  email: string;
}

/** The non-admin demo logins: one per login-capable seeded role. */
export const DEMO_LOGIN_USERS: readonly DemoLogin[] = [
  { role: "employee", name: "Employee", email: "employee@example.com" },
  { role: "manager", name: "Manager", email: "manager@example.com" },
];

/**
 * The demo logins to offer: the static non-admin set plus an admin entry
 * ONLY when `demoAdminEmail` names an address. Pure (no DB, no env reads)
 * so it is unit-testable; the caller gates on DEMO and provisions the
 * admin account (`ensureDemoAdminUser`) before offering it.
 */
export function buildDemoLoginOptions(
  demoAdminEmail: string | null | undefined,
): DemoLogin[] {
  const adminEmail = demoAdminEmail?.trim();
  const logins: DemoLogin[] = [...DEMO_LOGIN_USERS];
  if (adminEmail) {
    logins.push({ role: "admin", name: "Admin", email: adminEmail });
  }
  return logins;
}

/**
 * Legacy NEXT_PUBLIC_DEMO parsing ("true"/"1"). Mirrors `isDemoEnv` in
 * demo-reseed.ts; duplicated here (rather than imported) to avoid a
 * seed ↔ demo-reseed import cycle — the features/admin precedent reads
 * process.env directly for the same flag.
 */
function isDemoMode(): boolean {
  return process.env.DEMO === "true" || process.env.DEMO === "1";
}

/**
 * Idempotently ensure an admin user with the DEMO_ADMIN email exists
 * (TODO error fixing 3: "You are supposed to make admin account with this
 * email").
 *
 * - No-op (returns null, creates nothing) unless DEMO is on AND an address
 *   is named — "unset = no admin account creation".
 * - Upsert keyed on the unique email: an existing user with that address is
 *   promoted to admin (emailVerified too, so the magic-link verify's
 *   unproven-account path never touches it); a missing one is created.
 *   Safe to re-run on every seed/boot (Make Operations Idempotent).
 *
 * `email` overrides process.env.DEMO_ADMIN (the server passes its parsed
 * env value; the boot path calls it with no argument). Throws on a DB
 * failure so the caller can decide how loud to be.
 */
export async function ensureDemoAdminUser(
  email?: string,
): Promise<string | null> {
  const adminEmail = (email ?? process.env.DEMO_ADMIN)?.trim();
  if (!adminEmail || !isDemoMode()) return null;
  const db = getDb();
  await db
    .insert(users)
    .values({
      // A fresh id per provision is fine: the email is the dedup key, so a
      // re-run updates the existing row instead of inserting a second one.
      id: randomUUID(),
      email: adminEmail,
      name: "Demo Admin",
      role: "admin",
      emailVerified: true,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: { role: "admin", emailVerified: true, updatedAt: new Date() },
    });
  return adminEmail;
}

// ── Guard ──────────────────────────────────────────────────────────────────

/** Hosts the seed treats as local development (decision 3). */
const LOCAL_DEV_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * Refuse to seed anything that does not look like a local development
 * database. Passes when the URL host is local (or absent = unix socket);
 * throws otherwise unless `options.force`. A missing URL passes here so
 * `getDb()`'s own "DATABASE_URL is not set" error stays the single
 * source of that message.
 */
export function assertSeedAllowed(
  connectionString?: string,
  options: { force?: boolean } = {},
): void {
  if (options.force) return;
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) return; // getDb() throws the canonical missing-URL error
  let hostname: string | undefined;
  try {
    // WHATWG URL parses postgres:// URLs; hostname is lowercased.
    hostname = new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    hostname = undefined;
  }
  // Empty hostname = unix socket / local peer — allow. Unparseable URL =
  // fail closed (force required).
  if (
    hostname !== undefined &&
    (hostname === "" || LOCAL_DEV_HOSTNAMES.has(hostname))
  ) {
    return;
  }
  throw new Error(
    `Refusing to seed: the DATABASE_URL host "${hostname ?? "<unparseable>"}" is not a known local-development host (localhost/127.0.0.1/::1). If this really is a throwaway database, re-run with --force (CLI) or { force: true } (seedDatabase API).`,
  );
}

// ── Date helpers (UTC-based; the DB container runs UTC) ───────────────────

/** "YYYY-MM-DD" n days from today (negative = past) — for date columns. */
function daysFromNowUtc(n: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** Timestamp n days ago — for timestamp columns (dynamic, run-relative). */
function daysAgoTimestamp(n: number): Date {
  return new Date(Date.now() - n * 86_400_000);
}

/** Timestamp h hours ago — for timestamp columns (S1b: fresh mail
 *  timestamps; dynamic, run-relative like daysAgoTimestamp). */
function hoursAgoTimestamp(h: number): Date {
  return new Date(Date.now() - h * 3_600_000);
}

// ── Email demo-content constants (step 6.4 S1b, plan §3.6) ────────────────

/**
 * The UIDVALIDITY stamped on every seeded uid-bearing `email_messages`
 * row and on both `email_sync_states` rows — one coherent "mailbox
 * generation" for the demo dataset. A deterministic integer (no
 * randomness anywhere in the seed; 1_767_225_600 = 2026-01-01T00:00:00Z,
 * a plausible sync-time epoch). S9's sync engine compares this value
 * against the server's UIDVALIDITY; seeded rows simply agree with each
 * other so the guard story is coherent from day one.
 */
const EMAIL_UID_VALIDITY = 1_767_225_600;

/**
 * The §3.6 4-message thread: root + two INBOX replies + our Sent reply,
 * all sharing one thread key. The key itself is DERIVED (see
 * withThreadKey below) — these constants only feed the In-Reply-To /
 * References headers, exactly like parsed mail would.
 */
const THREAD_WYCENA_ROOT = "<seed-thread-wycena-1@mail.example.invalid>";
const THREAD_WYCENA_REPLY = "<seed-thread-wycena-2@mail.example.invalid>";
const THREAD_WYCENA_SENT = "<seed-thread-wycena-3@mail.example.invalid>";
const THREAD_WYCENA_ACCEPT = "<seed-thread-wycena-4@mail.example.invalid>";

/** References chains — space-joined, oldest first (the transfer.ts shape:
 *  `parsed.references` joined with " " into message_references). The
 *  first token of every chain is the root's Message-ID, so all four
 *  messages derive the same thread key. */
const THREAD_WYCENA_REFS_1 = THREAD_WYCENA_ROOT;
const THREAD_WYCENA_REFS_2 = `${THREAD_WYCENA_ROOT} ${THREAD_WYCENA_REPLY}`;
const THREAD_WYCENA_REFS_3 = `${THREAD_WYCENA_REFS_2} ${THREAD_WYCENA_SENT}`;

// ── Long-text builders (deterministic — no randomness anywhere) ───────────

/** Truncate to a varchar budget, ellipsis-safe (3 chars reserved). */
function fitVarchar(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 3)}...`;
}

const LONG_TEXT_PARAGRAPHS = [
  "Nadruk ekranowy realizujemy na automatycznej drukarni sitowej — każdy kolor to osobny sitodruk, dlatego wielokolorowe nadruki planujemy z wyprzedzeniem. Sitodruki wykonujemy w siatkach od 27 do 77 nici na centymetr, w zależności od drobności detalu w projekcie. Do materiałów naturalnych stosujemy farby wodorozcieńczalne, do syntetyków — plastizole, a przy nadrukach na materiały techniczne farby blokujące przenikanie.",
  "Materiały przyjmujemy w postaci bawełny, poliestru, mieszanki oraz tkanin technicznych — targowych i reklamowych. Zalecamy uprzednie pranie materiału z dodatkiem preparatu odkamieniaczego, co eliminuje zanieczyszczenia wpływające na jakość sitodruku. Dostawy materiałów od klientów przyjmujemy po uprzednim zgłoszeniu przez formularz zamówieniowy.",
  "Kolorystkę prowadzimy zgodnie z paletą Pantone, dobraną wzrokowo w kabinie świetlnej D65. Każdy odcień zatwierdzamy próbką sitodrukową przed drukiem właściwym — koszt próbki wliczony jest w wycenę przy nakładach powyżej 50 sztuk. Kolory fluorescencyjne drukujemy na podkładzie bieli, aby zachować nasycenie.",
  "Pakowanie i wysyłka: materiały składamy na pół, materiały białe pakujemy pojedynczo w torebki foliowe, zamówienia krytyczne wysyłamy kurierem w 24 godziny od akceptacji próbek. Magazyn prowadzi ewidencję stanów w module produkt — prosimy o zgłaszanie każdego nadruku bezpośrednio w systemie.",
];

/** ~3.5k characters of plausible, deterministic long-form text. */
function longText(extra: string[]): string {
  const numbered = extra.map((line, index) => `${index + 1}. ${line}`);
  return [...LONG_TEXT_PARAGRAPHS, ...numbered].join("\n\n");
}

const LONG_PRODUCT_DESCRIPTION = longText([
  "Gramatura 155–160 g/m², certyfikat OEKO-TEX Standard 100.",
  "Skład: 100% bawełna (GREY: 85% bawełna / 15% wiskoza).",
  "Rozmiary XS–5XL; 3XL+ dostępne w kolorach BK, NY, RB, WH, RD, OR, SY, GM.",
  "Pakowanie: karton 100 sztuk, paczka 10 sztuk.",
  "Wymiary (szerokość/długość cm): S 51/70, M 53/72, L 56/74, XL 58/76, XXL 61/78.",
  "Pielęgnacja: pranie w 40°C, prasowanie z lewej strony, nie prasować nadruku, suszenie bębnowe do 60°C, nie wybielać chlorowymi preparatami.",
  "Sitodruk: do 6 kolorów w cenie bazowej, każdy kolejny kolor to dopłata 15% do wyceny; nadruk dwustronny dostępny przy nakładach od 100 sztuk.",
  "Metka własna: projekt gratis przy zamówieniach od 200 sztuk; na życzenie metka ze składem i pielęgnacją w języku odbiorcy.",
]);

const LONG_CUSTOMER_NOTES_HTML = [
  "<p><strong>Klient strategiczny</strong> — sieć punktów retail, zamówzenia cykliczne co 2 tygodnie.</p>",
  "<p>Preferencje: jasne kolory, bawełna wyłącznie certyfikowana, pakowanie pojedyncze w torebki foliowe. Nie akceptujemy substitucji materiałów bez pisemnej zgody.</p>",
  "<ul><li>Fakturowanie: przelew 21 dni, dane do faktury w systemie.</li>",
  "<li>Odbiór: własny, poniedziałki i środy 8:00–16:00.</li>",
  "<li>Kontakt: mailowo; telefonów prosimy unikać przed 9:00.</li>",
  "<li>Audyty jakości: dwa razy w roku; prototypy zatwierdza dział jakości klienta.</li></ul>",
  "<p>Uwagi magazynowe: dostawy wyłącznie między 8:00 a 15:00, palety zwrotne po każdym odbiorze, numery listów przewozowych podane w mailu potwierdzającym.</p>",
  "<p>Ścieżka eskalacji: opiekun konta → dział jakości → zarząd. Reklamacje rozpatrujemy w 48 godzin roboczych; zwroty na fakturze, nie gotówką.</p>",
  "<p>Historia: 14 zamówień w 2026 roku, zero reklamacji. Rabat 7% od 100 sztuk, 12% od 300 sztuk — naliczany ręcznie przy tworzeniu zamówienia.</p>",
].join("\n");

const LONG_EMAIL_HTML = [
  "<p>Szanowni Państwo,</p>",
  "<p>zwracam się z zapytaniem ofertowym o wykonanie kompleksowego zestawu nadruków na kampanię wiosenną naszej firmy. Wymagania są następujące:</p>",
  "<ol><li>500 koszulek z nadrukiem 4-kolorowym (oba boki, metka wewnętrzna),</li>",
  "<li>200 bluz z kapturem z haftem logo (rozmiary M–XXL, równomierny rozkład),</li>",
  "<li>1000 torb bawełnianych z nadrukiem 1-kolorowym (nakład jednorazowy),</li>",
  "<li>300 kubików termicznych z grawerowaniem laserowym (indywidualne imiona),</li>",
  "<li>200 bluz z nadrukiem replikującym projekt z lat 90. (celowo retro).</li></ol>",
  "<p>Termin realizacji: nie później niż 30 dni od zatwierdzenia próbek. Próbki kolorów wymagane przed drukiem właściwym — prosimy o wycenę próbek razem z drukiem. Materiały: bawełna certyfikowana OEKO-TEX, torby wyłącznie z naturalnej niebielonej bawełny.</p>",
  "<p>Dodatkowo prosimy o informację o możliwości transportu paletowego (4 palety, 120 kg łącznie) oraz o warunkach rabatowych przy płatności 50% zaliczki. Zapytanie kompleksowe preferujemy — jeden harmonogram, jedna faktura końcowa, jeden adres dostawy (magazyn główny, ul. Piastowska 21, Białystok).</p>",
  "<p>Prosimy również o wskazanie, czy palety mogą być zastąpione skrzyniami kartonowymi z tego samego asortymentu (oszczędność miejsca w transporcie), oraz o dopuszczalną tolerancję kolorystyki Delta E przy druku 4-kolorowym na materiałach ciemnych.</p>",
  "<p>W razie pytań pozostaję do dyspozycji telefonicznie w godzinach 9–16. Ofertę prosimy przesłać w wersji PDF z kopią w formacie XML do integracji z naszym systemem zamówień.</p>",
  "<p>Z poważaniem,<br/>Zespół Zamówień Firmy Example sp. z o.o.</p>",
].join("\n");

const LONG_EMAIL_TEXT =
  "Szanowni Państwo,\n\n" +
  "zwracam się z prośbą o przygotowanie oferty na nadruki kampanii wiosennej: " +
  "500 koszulek (4 kolory, metka), 200 bluz (haft M–XXL), 1000 torb (1 kolor), " +
  "300 kubików (grawer imion), 200 bluz (projekt retro z lat 90.). " +
  "Termin: 30 dni od próbek. Próbki w cenie wyceny. " +
  "Materiały: bawełna OEKO-TEX, torby naturalne. Prosimy też o wycenę transportu " +
  "paletowego (4 palety, 120 kg) i warunków rabatowych przy 50% zaliczki. " +
  "Dodatkowo: czy palette można zastąpić skrzyniami kartonowymi oraz jaka jest " +
  "dopuszczalna tolerancja Delta E przy druku 4-kolorowym na materiałach ciemnych.\n\n" +
  "Z poważaniem, Zespół Zamówień Example sp. z o.o.";

const LONG_CHAT_MESSAGE =
  "Cześć! Sprawa kampanii wiosennej — przesyłam całe ustalenia jedną wiadomością, żeby nie gubić wątku. " +
  "Po pierwsze: sitodruk 4 kolorów rusza dziś wieczorem na maszynie 2, sita są przygotowane i umyte, a farby plastizolowe zamówione na stan magazynu głównego. " +
  "Po drugie: próbkę koloru RD zatwierdził klient mailowo wczoraj (zrzut ekranu w załącznikach zamówienia), więc drukujemy bez dalszych pytań — jeśli dostaniesz jeszcze jedno zdanie od jego opiekuna, zignoruj je i zapisz do notatki. " +
  "Po trzecie: suszarnia jest zarezerwowana na jutro 8:00–12:00, pakowanie pojedyncze w torebki foliowe — zgodnie z preferencjami klienta strategicznego. " +
  "Po czwarte: kurier odbiera w piątek 14:00, palety muszą być gotowe do 13:00; jeśli nie wyrobimy się na czas, torebki zapasowe czekają na stanie magazynowym (rezerwa 5% nakładu). " +
  "Po piąte: jeśli coś pójdzie nie tak z jakością sitodruku na partii rozmiaru M, najpierw sprawdź naprężenie sita, potem temperaturę suszarni — w zeszłym tygodniu to to było. " +
  "Daj znać, jeśli coś jest niejasne — wymówek dla opóźnień w tym tygodniu nie ma. 😄";

const LONG_GROUP_MESSAGE =
  "Porządek spotkania planistycznego (jutro 10:00, salka): " +
  "1) stan magazynu bawełny — wystarcza na 2 tygodnie, zamówienie w piątek; " +
  "2) harmonogram druków na styczeń — 3 kampanie, 2 terminy krytyczne (kurier 24h); " +
  "3) reklamacja folii od dostawcy — zwrot 49,99 zł zaksięgowany, temat zamknięty; " +
  "4) modernizacja modułu e-maili planowana na step 6 — prośba o zgłaszanie funkcji do wtorku; " +
  "5) welcome guide dla nowych pracowników — draft po stronie UI. " +
  "Każdy niebieski wpis proszę uzupełnić o swoje punkty do poniedziałku 12:00.";

// ── Seed ───────────────────────────────────────────────────────────────────

export interface SeedOptions {
  /**
   * Connection string override; defaults to `process.env.DATABASE_URL`
   * via `getDb()`. NOTE: `getDb()` caches its client on first call —
   * like the rest of the monorepo, the first connection wins in a
   * process that already opened a database.
   */
  connectionString?: string;
  /** Skip the production guard (decision 3). The CLI exposes it as `--force`. */
  force?: boolean;
}

export interface SeedResult {
  /** Row counts per table AFTER the seed (the idempotency proof). */
  counts: Record<string, number>;
  /** The feature tables truncated + re-inserted (see SEED_FEATURE_TABLES). */
  truncatedTables: readonly string[];
  /** The user ids upserted (never deleted — decision 2). */
  upsertedUserIds: readonly string[];
  durationMs: number;
}

/** dmKey — `${min}:${max}` with JS lexicographic order (chat design §2.3). */
function dmKeyFor(userIdA: string, userIdB: string): string {
  return userIdA < userIdB ? `${userIdA}:${userIdB}` : `${userIdB}:${userIdA}`;
}

/**
 * Seed the database: truncate the 21 feature tables, upsert the 7 seed
 * users, insert the full mock dataset in one transaction (a failure
 * leaves the database untouched), then count every table.
 *
 * Does NOT close the connection — the caller owns the client lifecycle
 * (the CLI calls `closeDb()`; stage 6.2's 24h reseed keeps the app's
 * pool alive).
 */
export async function seedDatabase(
  options: SeedOptions = {},
): Promise<SeedResult> {
  assertSeedAllowed(options.connectionString, { force: options.force });
  const startedAt = Date.now();
  const db = getDb(options.connectionString);

  await db.transaction(async (tx) => {
    // 1. Truncate the seed-owned tables (decision 1: no CASCADE — auth
    //    tables reference nothing here, so a plain TRUNCATE is exact).
    await tx.execute(
      sql`TRUNCATE TABLE ${sql.join(
        SEED_FEATURE_TABLES.map((table) => sql.identifier(table)),
        sql`, `,
      )} RESTART IDENTITY`,
    );

    // 2. Users — upsert by id, epoch audit timestamps (edge case),
    //    session/account/verification untouched (decision 2).
    await tx
      .insert(users)
      .values(
        SEED_USERS.map((user) => ({
          ...user,
          createdAt: EPOCH_TIMESTAMP,
          updatedAt: EPOCH_TIMESTAMP,
        })),
      )
      .onConflictDoUpdate({
        target: users.id,
        set: {
          name: sql`excluded.name`,
          email: sql`excluded.email`,
          role: sql`excluded.role`,
          emailVerified: sql`excluded.email_verified`,
          createdAt: sql`excluded.created_at`,
          updatedAt: sql`excluded.updated_at`,
        },
      });

    // 3. Addresses (ids resolved for customer/order FKs).
    const longStreetName = fitVarchar(
      "ul. Aleksandra Fredry — ciąg pieszy Starego Miasta obsadzony lipami, " +
        "z serią posesji od numeru 1 do 120 włącznie oraz ogrodami tylnymi " +
        "sięgającymi aż do ul. Królewskiej, znany z weekendowego jarmarku " +
        "rzemieślniczego, nocnej zmiany strażników miejskich i corocznego " +
        "festiwalu latarni ulicznych przyciągającego tłumy zwiedzających " +
        "z całego wybrzeża",
      255,
    );
    const addressGdynia = await insertRow(
      tx,
      addresses,
      {
        streetName: "Lawendowa",
        streetNumber: "123",
        apartmentNumber: "45",
        secondLine: "",
        postCode: "12-456",
        city: "Gdynia",
        province: "pomorskie",
      },
      "address",
    );
    const addressGdansk = await insertRow(
      tx,
      addresses,
      {
        streetName: "Długa",
        streetNumber: "12",
        apartmentNumber: "",
        secondLine: "biuro 3",
        postCode: "80-801",
        city: "Gdańsk",
        province: "pomorskie",
      },
      "address",
    );
    const addressZakopane = await insertRow(
      tx,
      addresses,
      {
        streetName: "Krupówki",
        streetNumber: "5",
        apartmentNumber: "2",
        secondLine: "",
        postCode: "34-500",
        city: "Zakopane",
        province: "malopolskie",
      },
      "address",
    );
    const addressBialystok = await insertRow(
      tx,
      addresses,
      {
        streetName: "Piastowska",
        streetNumber: "21",
        apartmentNumber: "",
        secondLine: "",
        postCode: "15-100",
        city: "Białystok",
        province: "podlaskie",
      },
      "address",
    );
    // Edge case: 255-char street name (varchar budget stress).
    await insertRow(
      tx,
      addresses,
      {
        streetName: longStreetName,
        streetNumber: "1A",
        apartmentNumber: "",
        secondLine: "",
        postCode: "00-001",
        city: "Warszawa",
        province: "mazowieckie",
      },
      "address",
    );

    // 4. Customers (long HTML notes on #1; epoch audit on the template).
    const customerKowalski = await insertRow(
      tx,
      customers,
      {
        username: "test.user.1",
        firstname: "Jan",
        lastname: "Kowalski",
        email: "jan.kowalski@example.com",
        phoneNumber: "48 123 123 132",
        companyName: "Jan Kowalski & Friends sp. z o.o.",
        // Edge case: very long rich-text notes.
        notes: LONG_CUSTOMER_NOTES_HTML,
        addressId: addressGdynia,
        isTemplate: false,
      },
      "customer",
    );
    const customerNowak = await insertRow(
      tx,
      customers,
      {
        username: "test.user.2",
        firstname: "Anna",
        lastname: "Nowak",
        email: "anna.nowak@example.com",
        phoneNumber: "48 600 100 200",
        companyName: "Nowak Print sp. z o.o.",
        notes: "<p>Stała klientka — rabat na duże nakłady.</p>",
        addressId: addressGdansk,
        isTemplate: false,
      },
      "customer",
    );
    // Legacy fixture continuity; the no-address state is deliberate.
    const customerTest = await insertRow(tx, customers, {
      username: "test.user.3",
      firstname: "Test",
      lastname: "Test",
      email: "",
      phoneNumber: "",
      companyName: "",
      notes: "<p></p>",
      addressId: null,
      isTemplate: false,
    });
    const customerBluevoid = await insertRow(
      tx,
      customers,
      {
        username: "bluevoid",
        firstname: "",
        lastname: "",
        email: "zamowienia@bluevoid.example.com",
        phoneNumber: "",
        companyName: "Blue Void Magazyn sp. z o.o.",
        notes: "<p>Zamówienia wewnętrzne — magazyn główny.</p>",
        addressId: addressZakopane,
        isTemplate: false,
      },
      "customer",
    );
    // Template customer (AddModal picker flow) + epoch audit (edge).
    const customerTemplate = await insertRow(
      tx,
      customers,
      {
        username: "template.klient",
        firstname: "Szablon",
        lastname: "Klient",
        email: "",
        phoneNumber: "",
        companyName: "Szablon: klient firmowy",
        notes: "<p></p>",
        addressId: null,
        isTemplate: true,
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
      "customer",
    );

    // 5. Products (long description; negative unit price + epoch audit
    //    on the premium; unique names — the schema enforces uniqueness).
    const productKoszulka = await insertRow(
      tx,
      products,
      {
        name: "Koszulka",
        category: "koszulka",
        // Edge case: very long product description (~3.5k chars).
        description: LONG_PRODUCT_DESCRIPTION,
        unitPrice: "24.99",
        colors: [
          "#00A6B6",
          "#F54D80",
          "#FF681F",
          "#000e1c",
          "#D0E1D9",
          "#77BC21",
          "#4F4A34",
        ],
        sizes: ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL", "5XL"],
        isTemplate: false,
      },
      "product",
    );
    const productBluza = await insertRow(
      tx,
      products,
      {
        name: "Bluza z kapturem",
        category: "bluza",
        description:
          "Bluza z kapturem, przędza drianka 320 g/m², kieszeń kangurka.",
        unitPrice: "49.99",
        colors: ["#263238", "#eceff1"],
        sizes: ["S", "M", "L", "XL"],
        isTemplate: false,
      },
      "product",
    );
    await insertRow(
      tx,
      products,
      {
        name: "Kubek termiczny",
        category: "akcesoria",
        description: "Kubek termiczny 350 ml, stal nierdzewna, grawer.",
        unitPrice: "19.50",
        colors: [],
        sizes: [],
        isTemplate: false,
      },
      "product",
    );
    // Edge cases: negative unit price (-25.00) + epoch audit timestamps.
    const productKoszulkaPremium = await insertRow(
      tx,
      products,
      {
        name: "Koszulka premium",
        category: "koszulka premium",
        description: "Koszulka premium z bawełny pima, gramatura 180 g/m².",
        unitPrice: "-25.00",
        colors: ["#ffffff", "#000000"],
        sizes: ["M", "L"],
        isTemplate: false,
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
      "product",
    );
    const productTorba = await insertRow(
      tx,
      products,
      {
        name: "Torba bawełniana",
        category: "akcesoria",
        description: "Torba bawełniana naturalna, 100 g/m², uchwyty.",
        unitPrice: "14.00",
        colors: ["#ffffff", "#000000"],
        sizes: [],
        isTemplate: false,
      },
      "product",
    );
    await insertRow(
      tx,
      products,
      {
        name: "Szablon: produkt bazowy",
        category: "szablon",
        description: "",
        unitPrice: "0",
        colors: [],
        sizes: [],
        isTemplate: true,
      },
      "product",
    );

    // 6. Files (mock uploads — the bytes do not exist on disk, see the
    //    stage report; negative size edge on the PDF).
    const fileMockup = await insertRow(
      tx,
      files,
      {
        size: 245_760,
        filepath: "./uploads/seed-mockup-kampania-wiosna.png",
        originalFilename: "mockup-kampania-wiosna.png",
        newFilename: "seed-mockup-kampania-wiosna.png",
        filename: "seed-mockup-kampania-wiosna.png",
        mimetype: "image/png",
        hash: "s6f000001",
        token: "", // empty token = public per the /api/files route
        width: 1920,
        height: 1080,
      },
      "file",
    );
    // Edge case: negative file size.
    const fileInvoice = await insertRow(
      tx,
      files,
      {
        size: -1,
        filepath: "./uploads/seed-faktura-2026-12.pdf",
        originalFilename: "faktura-2026-12.pdf",
        newFilename: "seed-faktura-2026-12.pdf",
        filename: "seed-faktura-2026-12.pdf",
        mimetype: "application/pdf",
        hash: "s6f000002",
        token: "seed-token-gated", // exercises the token gate
        width: null,
        height: null,
      },
      "file",
    );
    const fileProject = await insertRow(
      tx,
      files,
      {
        size: 8_192,
        filepath: "./uploads/seed-projekt-zrodlowy.penpot",
        originalFilename: "projekt-zrodlowy.penpot",
        newFilename: "seed-projekt-zrodlowy.penpot",
        filename: "seed-projekt-zrodlowy.penpot",
        mimetype: "application/octet-stream",
        hash: "s6f000003",
        token: "",
        width: null,
        height: null,
      },
      "file",
    );
    // S1b: the quote PDF carried by the Sent thread reply (§2 row 3 —
    // sent attachments are `files` rows referenced by the sent
    // `email_messages` row via the join; the list API's hasAttachment is
    // an EXISTS over that join).
    const fileQuote = await insertRow(
      tx,
      files,
      {
        size: 132_096,
        filepath: "./uploads/seed-wycena-kampania-wiosna.pdf",
        originalFilename: "wycena-kampania-wiosna.pdf",
        newFilename: "seed-wycena-kampania-wiosna.pdf",
        filename: "seed-wycena-kampania-wiosna.pdf",
        mimetype: "application/pdf",
        hash: "s6f000005",
        token: "",
        width: null,
        height: null,
      },
      "file",
    );
    // Edge case: epoch audit timestamps.
    await insertRow(
      tx,
      files,
      {
        size: 1_024,
        filepath: "./uploads/seed-logo.svg",
        originalFilename: "logo.svg",
        newFilename: "seed-logo.svg",
        filename: "seed-logo.svg",
        mimetype: "image/svg+xml",
        hash: "s6f000004",
        token: "",
        width: 512,
        height: 512,
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
      "file",
    );

    // 7. Email credentials — reserved .invalid hosts, fake password
    //    (decision 4). No live IMAP server is required or contacted.
    //    S1b fills the modernization columns (plan §3.4) with coherent
    //    demo values. Both stay `auth_type='password'` by design: an
    //    oauth2 credential is created by the S11 Google-connect flow
    //    (which sets host/port itself), and seeding one WITHOUT a token
    //    row would be incoherent — tokens are written encrypted only
    //    (§5.4), so `email_oauth_tokens` stays empty (see header).
    const credentialMain = await insertRow(
      tx,
      email_credentials,
      {
        host: "imap.example.invalid",
        port: 993,
        user: "demo@example.invalid",
        protocol: "imap",
        password: "seed-not-a-real-password",
        secure: true,
        authType: "password",
        smtpHost: "smtp.example.invalid",
        smtpPort: 465,
        smtpSecure: true,
        signature:
          "Pozdrawiam serdecznie\nBiuro — BlueVoid\nbiuro@example.invalid",
      },
      "email credential",
    );
    // Edge case: epoch audit timestamps on the second credential.
    const credentialArchive = await insertRow(
      tx,
      email_credentials,
      {
        host: "mail.example.invalid",
        port: 143,
        user: "archiwum@example.invalid",
        protocol: "imap",
        password: "seed-not-a-real-password",
        secure: false,
        authType: "password",
        // SMTP fields mirror the credential's plain (non-TLS) shape.
        smtpHost: "mail.example.invalid",
        smtpPort: 587,
        smtpSecure: false,
        signature:
          "Pozdrawiam\nArchiwum — BlueVoid\narchiwum@example.invalid",
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
      "email credential",
    );

    await tx.insert(email_credentials_to_users).values([
      { emailCredentialsId: credentialMain, userId: "seed-admin-user" },
      { emailCredentialsId: credentialMain, userId: "seed-employee-user" },
      { emailCredentialsId: credentialArchive, userId: "seed-manager-user" },
    ]);

    // 7b. Email sync states (S1b, plan §3.3/§3.6) — one row per
    //     credential's INBOX so the S9/S12 sync indicator has a coherent
    //     resting state on day one: idle, last-synced hours ago, lastUid
    //     at the highest uid the seed placed in that mailbox (a first
    //     real sync then searches only NEWER uids), uidValidity matching
    //     the seeded rows' uid_validity. No 'syncing'/'error' rows:
    //     those are transient engine states S9 owns — pressing sync in
    //     demo mode lands them naturally (no IMAP server exists, plan
    //     §6.2), and a seeded 'error' would fake a failure that never
    //     happened.
    await tx.insert(emailSyncStates).values([
      {
        emailCredentialsId: credentialMain,
        mailbox: "INBOX",
        lastUid: 110, // newest uid seeded into demo@'s INBOX space
        uidValidity: EMAIL_UID_VALIDITY,
        status: "idle",
        lastSyncedAt: hoursAgoTimestamp(3),
      },
      {
        // Edge case: epoch audit timestamps (one metadata-bearing row
        //     per table — the established seed edge policy).
        emailCredentialsId: credentialArchive,
        mailbox: "INBOX",
        lastUid: 202, // newest uid seeded into archiwum@'s INBOX space
        uidValidity: EMAIL_UID_VALIDITY,
        status: "idle",
        lastSyncedAt: hoursAgoTimestamp(26),
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
    ]);

    // 8. Email messages (order-linked for OrderMessagesView; epoch date
    //    + negative uid edges; long html/text bodies). S1b adds the
    //    client-store columns: seen/starred mixes, uid_validity, and
    //    thread keys via the canonical derivation (withThreadKey).
    //    Folder layout for the read API's lists/counts (plan §3.6):
    //    demo@ has INBOX (8: 4 unread, 2 starred) + Sent (2) + Drafts
    //    (1) + Trash (1) + Archive (1); archiwum@ has INBOX (2: 1
    //    unread) — 15 messages total.
    const messageOrderRequest = await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Zamówienie nadruku — 50 koszulek",
        from: "Jan Kowalski <jan.kowalski@example.com>",
        to: "biuro@example.invalid",
        date: daysAgoTimestamp(2),
        html: "<p>Dzień dobry,</p><p>chciałbym zamówić 50 koszulek z nadrukiem loga — 3 kolory, rozmiary M/L/XL. Proszę o wycenę i termin.</p><p>Pozdrawiam, Jan Kowalski</p>",
        text: "Dzień dobry, chciałbym zamówić 50 koszulek z nadrukiem loga — 3 kolory, rozmiary M/L/XL. Proszę o wycenę i termin. Pozdrawiam, Jan Kowalski",
        messageId: "<seed-msg-1@mail.example.invalid>",
        messageUid: 101,
        mailbox: "INBOX",
        clientUser: "demo@example.invalid",
        headerLines: [
          "Received: from mail.example.invalid by imap.example.invalid",
          "X-Seed-Script: step6-1",
        ],
        textAsHtml:
          "<p>Dzień dobry, chciałbym zamówić 50 koszulek z nadrukiem loga.</p>",
        // Read — the message is attached to an order (it was opened).
        seen: true,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    // Edge cases: epoch date + very long html/text bodies.
    const messageLongInquiry = await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject:
          "Bardzo długie zapytanie ofertowe — niestandardowe odcienie i nakłady",
        from: "Zespół Zamówień <zamowienia@example.com>",
        to: "biuro@example.invalid",
        date: EPOCH_TIMESTAMP,
        html: LONG_EMAIL_HTML,
        text: LONG_EMAIL_TEXT,
        messageId: "<seed-msg-2@mail.example.invalid>",
        messageUid: 102,
        mailbox: "INBOX",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1 (unix-0 date)"],
        textAsHtml: LONG_EMAIL_HTML.replaceAll("\n", "<br/>"),
        seen: true,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      }),
      "email message",
    );
    // Edge case: negative message uid (kept per the edge policy — a
    // reply-shaped subject with no references: the canonical derivation
    // falls back to the message's own Message-ID, so it simply never
    // groups; recorded in the S1b report).
    const messageComplaint = await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Re: wycena folii — reklamacja",
        from: "Nowak Print <anna.nowak@example.com>",
        to: "biuro@example.invalid",
        date: daysAgoTimestamp(5),
        html: "<p>Dzień dobry, folia z poniedziałkowej dostawy ma rysy — reklamuję 2 sztuki. Zwrot na fakturze.</p>",
        text: "Dzień dobry, folia z poniedziałkowej dostawy ma rysy — reklamuję 2 sztuki. Zwrot na fakturze.",
        messageId: "<seed-msg-3@mail.example.invalid>",
        messageUid: -5,
        mailbox: "INBOX",
        clientUser: "demo@example.invalid",
        headerLines: [],
        textAsHtml: "<p>Dzień dobry, folia ma rysy — reklamuję 2 sztuki.</p>",
        seen: true,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    // The message with attachments (join table + messageFileId). S1b:
    // the unread + starred demo row — feeds the folder badge and the
    // Starred virtual folder.
    const messageGraphics = await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Grafika do druku — załączniki",
        from: "Studio Kreatywne <biuro@studio.example.com>",
        to: "biuro@example.invalid",
        date: daysAgoTimestamp(1),
        html: "<p>Cześć! W załączniku pełna grafika do kampanii: mockup, faktura zaliczkowa i plik źródłowy. Logo w SVG do druku sitowego.</p>",
        text: "Cześć! W załączniku pełna grafika do kampanii: mockup, faktura zaliczkowa i plik źródłowy.",
        messageId: "<seed-msg-4@mail.example.invalid>",
        messageUid: 104,
        mailbox: "INBOX",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1 (attachments)"],
        textAsHtml: "<p>Grafika w załączniku.</p>",
        messageFileId: fileProject,
        seen: false,
        starred: true,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );

    await tx.insert(email_messages_to_files).values([
      { emailMessageId: messageGraphics, fileId: fileMockup },
      { emailMessageId: messageGraphics, fileId: fileInvoice },
    ]);

    // 8b. S1b email content (plan §3.6): the 4-message thread, the
    //     Sent/Drafts/Trash/Archive folders and the second credential's
    //     inbox. Thread keys are DERIVED (withThreadKey → the canonical
    //     threading module), so root + all three replies provably share
    //     one key — the S5 thread query and the S12 thread badges have
    //     something real to group from day one.
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Kampania wiosenna — wycena bluz z logo",
        from: "Jan Kowalski <jan.kowalski@example.com>",
        to: "biuro@example.invalid",
        date: hoursAgoTimestamp(6),
        html: "<p>Dzień dobry,</p><p>czy mogę prosić o wycenę 200 bluz z kapturem z haftem logo na kampanię wiosenną? Rozmiary M–XL, kolor granatowy. Zależy nam na terminie do końca lutego.</p><p>Pozdrawiam, Jan Kowalski</p>",
        text: "Dzień dobry, czy mogę prosić o wycenę 200 bluz z kapturem z haftem logo na kampanię wiosenną? Rozmiary M–XL, kolor granatowy. Zależy nam na terminie do końca lutego. Pozdrawiam, Jan Kowalski",
        messageId: THREAD_WYCENA_ROOT,
        messageUid: 105,
        mailbox: "INBOX",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (thread root)"],
        textAsHtml:
          "<p>Prośba o wycenę 200 bluz z kapturem z haftem logo (M–XL, granat).</p>",
        seen: false, // unread — feeds the INBOX badge demo
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Re: Kampania wiosenna — wycena bluz z logo",
        from: "Jan Kowalski <jan.kowalski@example.com>",
        to: "biuro@example.invalid",
        date: hoursAgoTimestamp(5),
        html: "<p>Dzień dobry,</p><p>doprecyzowanie do zapytania o wycenę bluz: proszę o rozkład rozmiarów S/M/L/XL po równo oraz o propozycję tańszego materiału, jeśli haft wyjdzie drożej niż sitodruk.</p><p>Pozdrawiam, Jan Kowalski</p>",
        text: "Dzień dobry, doprecyzowanie do zapytania o wycenę bluz: proszę o rozkład rozmiarów S/M/L/XL po równo oraz o propozycję tańszego materiału, jeśli haft wyjdzie drożej niż sitodruk. Pozdrawiam, Jan Kowalski",
        messageId: THREAD_WYCENA_REPLY,
        messageUid: 106,
        mailbox: "INBOX",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (thread reply)"],
        textAsHtml:
          "<p>Doprecyzowanie: rozkład rozmiarów S–XL po równo i tańszy materiał przy hafcie.</p>",
        inReplyTo: THREAD_WYCENA_ROOT,
        messageReferences: THREAD_WYCENA_REFS_1,
        seen: false,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    // Our reply — lives in the DB-side Sent folder (§3.2: mailbox
    // 'Sent', credential user as clientUser, NO uid, so the unique
    // partial sync index never sees it). Carries the quote PDF as a
    // join-row attachment (S8's sent-attachment shape).
    const messageThreadSent = await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Re: Kampania wiosenna — wycena bluz z logo",
        from: "Biuro <biuro@example.invalid>",
        to: "Jan Kowalski <jan.kowalski@example.com>",
        date: hoursAgoTimestamp(4),
        html: "<p>Dzień dobry,</p><p>w załączniku przesyłamy wycenę: 200 bluz z kapturem, haft logo 3 kolory, rozkłady S–XL równomiernie. Alternatywa: sitodruk — około 15% taniej przy tym nakładzie. Termin realizacji: 3 tygodnie od akceptacji.</p><p>Pozdrawiamy serdecznie<br/>Biuro — BlueVoid</p>",
        text: "Dzień dobry, w załączniku przesyłamy wycenę: 200 bluz z kapturem, haft logo 3 kolory, rozkłady S–XL równomiernie. Alternatywa: sitodruk — około 15% taniej przy tym nakładzie. Termin realizacji: 3 tygodnie od akceptacji. Pozdrawiamy serdecznie, Biuro — BlueVoid",
        messageId: THREAD_WYCENA_SENT,
        messageUid: null,
        mailbox: "Sent",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (thread reply, Sent)"],
        textAsHtml:
          "<p>Wycena w załączniku: haft lub sitodruk (15% taniej), termin 3 tygodnie.</p>",
        inReplyTo: THREAD_WYCENA_REPLY,
        messageReferences: THREAD_WYCENA_REFS_2,
        seen: true,
        starred: false,
      }),
      "email message",
    );
    await tx.insert(email_messages_to_files).values([
      { emailMessageId: messageThreadSent, fileId: fileQuote },
    ]);
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Re: Kampania wiosenna — wycena bluz z logo",
        from: "Jan Kowalski <jan.kowalski@example.com>",
        to: "biuro@example.invalid",
        date: hoursAgoTimestamp(2),
        html: "<p>Dzień dobry,</p><p>dziękuję za wycenę — akceptujemy wariant sitodrukowy. Rozkłady S/M/L/XL po 50 sztuk. Proszę o start produkcji i potwierdzenie terminu.</p><p>Pozdrawiam, Jan Kowalski</p>",
        text: "Dzień dobry, dziękuję za wycenę — akceptujemy wariant sitodrukowy. Rozkłady S/M/L/XL po 50 sztuk. Proszę o start produkcji i potwierdzenie terminu. Pozdrawiam, Jan Kowalski",
        messageId: THREAD_WYCENA_ACCEPT,
        messageUid: 107,
        mailbox: "INBOX",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (thread reply)"],
        textAsHtml:
          "<p>Akceptacja wyceny — start produkcji, rozkłady S–XL po 50 sztuk.</p>",
        inReplyTo: THREAD_WYCENA_SENT,
        messageReferences: THREAD_WYCENA_REFS_3,
        seen: true,
        starred: true, // the accepted deal — starred demo row #2
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    // Standalone INBOX rows: one unread newsletter (badge demo), then
    // the DB-side folders so folderCounts and the sidebar have substance.
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Oferta tygodnia: farby plastizolowe -30%",
        from: "Marketpress <newsletter@example.com>",
        to: "biuro@example.invalid",
        date: hoursAgoTimestamp(8),
        html: "<p>Tylko w tym tygodniu: farby plastizolowe -30% na całe asortymenty, dostawa gratis od 5 kg. Oferta wygasa w niedzielę.</p>",
        text: "Tylko w tym tygodniu: farby plastizolowe -30% na całe asortymenty, dostawa gratis od 5 kg. Oferta wygasa w niedzielę.",
        messageId: "<seed-msg-5@mail.example.invalid>",
        messageUid: 108,
        mailbox: "INBOX",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (newsletter)"],
        textAsHtml: "<p>Farby plastizolowe -30% w tym tygodniu.</p>",
        seen: false,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    // Sent (standalone): the holiday order's shipping confirmation —
    // continues the orderSwiateczne story (kurier 19.12).
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Zamówienie świąteczne — potwierdzenie wysyłki",
        from: "Biuro <biuro@example.invalid>",
        to: "Anna Nowak <anna.nowak@example.com>",
        date: daysAgoTimestamp(3),
        html: "<p>Dzień dobry,</p><p>potwierdzamy wysyłkę zamówienia świątecznego kurierem 19.12 — numer listu przewozowego w panelu zamówienia. Prosimy o potwierdzenie odbioru.</p><p>Pozdrawiamy serdecznie<br/>Biuro — BlueVoid</p>",
        text: "Dzień dobry, potwierdzamy wysyłkę zamówienia świątecznego kurierem 19.12 — numer listu przewozowego w panelu zamówienia. Prosimy o potwierdzenie odbioru. Pozdrawiamy serdecznie, Biuro — BlueVoid",
        messageId: "<seed-msg-6@mail.example.invalid>",
        messageUid: null,
        mailbox: "Sent",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (Sent)"],
        textAsHtml: "<p>Wysyłka kurierem 19.12 — potwierdzenie odbioru.</p>",
        seen: true,
        starred: false,
      }),
      "email message",
    );
    // Drafts (DB-only in v1, §3.2): NO messageId on purpose — the row
    // exercises the canonical derivation's THIRD branch (thread_key =
    // normalizeSubject(subject)), which is what an in-app draft computes
    // before send assigns a Message-ID.
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Kubiki z logo — robocza odpowiedź",
        from: "Biuro <biuro@example.invalid>",
        to: "",
        date: hoursAgoTimestamp(1),
        html: "<p>wstęp: dopytać event managera o dokładny termin, potem podać cenę jednostową i termin graweru — partia testowa z 15.12 przyjęta bez uwag.</p>",
        text: "wstęp: dopytać event managera o dokładny termin, potem podać cenę jednostkową i termin graweru.",
        messageId: null,
        messageUid: null,
        mailbox: "Drafts",
        clientUser: "demo@example.invalid",
        headerLines: [],
        textAsHtml: "<p>Draft: dopytać o termin, potem cena + termin graweru.</p>",
        seen: false, // read state is meaningless for drafts — left default
        starred: false,
      }),
      "email message",
    );
    // Trash: an old newsletter, "moved" (mailbox + uid retained, as a
    // DB-side move per §3.2 keeps them).
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Newsletter: ostatnie sztuki — wyprzedaż magazynu",
        from: "Marketpress <newsletter@example.com>",
        to: "biuro@example.invalid",
        date: daysAgoTimestamp(10),
        html: "<p>Ostatnie sztuki z magazynu — wyprzedaż do wyczerpania zapasów.</p>",
        text: "Ostatnie sztuki z magazynu — wyprzedaż do wyczerpania zapasów.",
        messageId: "<seed-msg-8@mail.example.invalid>",
        messageUid: 109,
        mailbox: "Trash",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (moved to Trash)"],
        textAsHtml: "<p>Wyprzedaż magazynu — ostatnie sztuki.</p>",
        seen: true,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    // Archive: the summer order's invoice confirmation — continues the
    // orderArchiwum story.
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Faktura 12/2026 — Zamówienie letnie",
        from: "Księgowość <ksiegowosc@example.com>",
        to: "biuro@example.invalid",
        date: daysAgoTimestamp(30),
        html: "<p>W załączeniu faktura 12/2026 za realizację zamówienia letniego. Płatność 21 dni.</p>",
        text: "W załączeniu faktura 12/2026 za realizację zamówienia letniego. Płatność 21 dni.",
        messageId: "<seed-msg-9@mail.example.invalid>",
        messageUid: 110,
        mailbox: "Archive",
        clientUser: "demo@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (moved to Archive)"],
        textAsHtml: "<p>Faktura 12/2026 — zamówienie letnie, płatność 21 dni.</p>",
        seen: true,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    // The second credential's inbox (archiwum@example.invalid — assigned
    // to the manager user): the MultiTabs strip shows two mailboxes, and
    // each role's read-API scope has meaningful content.
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Kopia: raport miesięczny — grudzień 2026",
        from: "Manager Demo <manager@example.com>",
        to: "archiwum@example.invalid",
        date: daysAgoTimestamp(2),
        html: "<p>W kopii przesyłam raport miesięczny za grudzień — stan magazynu i realizacje kampanii.</p>",
        text: "W kopii przesyłam raport miesięczny za grudzień — stan magazynu i realizacje kampanii.",
        messageId: "<seed-msg-10@mail.example.invalid>",
        messageUid: 201,
        mailbox: "INBOX",
        clientUser: "archiwum@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (archive credential)"],
        textAsHtml: "<p>Raport miesięczny za grudzień — kopia.</p>",
        seen: true,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );
    await insertRow(
      tx,
      email_messages,
      withThreadKey({
        subject: "Przypomnienie: audyt jakości w tym tygodniu",
        from: "Dział Jakości <jakosc@example.com>",
        to: "archiwum@example.invalid",
        date: hoursAgoTimestamp(4),
        html: "<p>Przypominamy o audycie jakości — czwartek 10:00, salka. Prosimy o przygotowanie kart kontroli sitodruku.</p>",
        text: "Przypominamy o audycie jakości — czwartek 10:00, salka. Prosimy o przygotowanie kart kontroli sitodruku.",
        messageId: "<seed-msg-11@mail.example.invalid>",
        messageUid: 202,
        mailbox: "INBOX",
        clientUser: "archiwum@example.invalid",
        headerLines: ["X-Seed-Script: step6-1b (archive credential)"],
        textAsHtml: "<p>Audyt jakości — czwartek 10:00.</p>",
        seen: false,
        starred: false,
        uidValidity: EMAIL_UID_VALIDITY,
      }),
      "email message",
    );

    // 9. Orders — all six status values, archived + template states,
    //    dynamic dates for the calendar, Unix-0 + negative edges.
    const orderKampania = await insertOrderRow(tx, {
      name: "Nadruk logo — kampania wiosenna",
      status: "in_production",
      notes:
        "<p>Nadruk 4-kolorowy na koszulkach i bluzach. Próbka RD zatwierdzona mailowo 21.12.</p>",
      price: "450.00",
      isPricePaid: false,
      isInWarehouse: false,
      isProductOrdered: true,
      dateOfCompletion: daysFromNowUtc(3),
      dateOfAdmission: daysFromNowUtc(-7),
      workstationType: "screen_printing",
      pickupMethod: "in_person",
      settlement: "invoice",
      workTime: 3.5,
      customerId: customerKowalski,
      addressId: addressGdynia,
    });
    const orderSzpital = await insertOrderRow(tx, {
      name: "Koszulki dla szpitala — nadruk logo",
      status: "accepted",
      notes:
        "<p>Nadruk jedno-kolorowy, pakowanie pojedyncze. Faktura 21 dni.</p>",
      price: "1200.00",
      isPricePaid: true,
      isInWarehouse: false,
      isProductOrdered: false,
      dateOfCompletion: daysFromNowUtc(5),
      dateOfAdmission: daysFromNowUtc(-3),
      workstationType: "foil",
      pickupMethod: "shipping",
      settlement: "invoice",
      workTime: 1,
      customerId: customerNowak,
      addressId: addressGdansk,
    });
    const orderKubiki = await insertOrderRow(tx, {
      name: "Kubiki z logo — event firmowy",
      status: "planned",
      // Edge case: 255-char notes (the schema's varchar budget — the
      // longest an order note can be; fitVarchar keeps the HTML prefix
      // intact and the result is exactly at the column limit).
      notes: fitVarchar(
        "<p>Kubiki grawerowane laserowo, indywidualne imiona. Klient prosił o równy rozstaw graweru i brak rys na powierzchni — partia testowa z 15.12 przyjęta bez uwag. Druk rusza po zatwierdzeniu ostatecznego próbkowania koloru przez klienta; grawer musi wytrzymać zmywarkę 60°C i nie ścierać się przy kontakcie z tabletkami do zmywania.</p>",
        255,
      ),
      price: "180.50",
      isPricePaid: false,
      isInWarehouse: false,
      isProductOrdered: false,
      dateOfCompletion: daysFromNowUtc(10),
      dateOfAdmission: daysFromNowUtc(-1),
      workstationType: "dtf",
      pickupMethod: "not_set",
      settlement: "not_set",
      workTime: 0.5,
      customerId: customerBluevoid,
      addressId: addressZakopane,
    });
    const orderFolia = await insertOrderRow(tx, {
      name: "Folia — wieszacze reklamowe",
      status: "wrapped",
      notes:
        "<p>Reklamacja folii zamknięta zwrotem 49,99 zł. Wieszacze dokończone z zapasu.</p>",
      // Edge cases: negative price (varchar column) + negative workTime.
      price: "-199.99",
      isPricePaid: true,
      isInWarehouse: true,
      isProductOrdered: true,
      dateOfCompletion: daysFromNowUtc(1),
      dateOfAdmission: daysFromNowUtc(-10),
      workstationType: "foil",
      pickupMethod: "delivery",
      settlement: "receipt",
      workTime: -2.5,
      customerId: customerKowalski,
      addressId: addressGdynia,
    });
    const orderSwiateczne = await insertOrderRow(tx, {
      name: "Zamówienie świąteczne",
      status: "sent",
      notes: "<p>Wysyłka kurierem 19.12, potwierdzenie odbioru w systemie.</p>",
      price: "890.00",
      isPricePaid: true,
      isInWarehouse: false,
      isProductOrdered: true,
      dateOfCompletion: daysFromNowUtc(-2),
      dateOfAdmission: daysFromNowUtc(-20),
      workstationType: "not_set",
      pickupMethod: "shipping",
      settlement: "invoice",
      workTime: 2,
      customerId: customerNowak,
      addressId: addressGdansk,
    });
    const orderTargi = await insertOrderRow(tx, {
      name: "Pilny nadruk na targi",
      status: "rejected",
      notes: "<p></p>",
      price: "0",
      isPricePaid: false,
      isInWarehouse: false,
      isProductOrdered: false,
      dateOfCompletion: daysFromNowUtc(2),
      dateOfAdmission: daysFromNowUtc(0),
      workstationType: "screen_printing",
      pickupMethod: "in_person",
      settlement: "not_set",
      workTime: 0,
      customerId: null,
      addressId: null,
    });
    // Edge cases: Unix-0 completion AND admission dates (the calendar
    // shows this order only when navigated back to January 1970 —
    // deliberate), plus epoch audit timestamps.
    const orderUnixZero = await insertOrderRow(tx, {
      name: "Zamówienie z Unix 0",
      status: "planned",
      notes: "<p>Edge case: daty na Unix 0 (1970-01-01).</p>",
      price: "",
      isPricePaid: false,
      isInWarehouse: false,
      isProductOrdered: false,
      dateOfCompletion: EPOCH_DATE,
      dateOfAdmission: EPOCH_DATE,
      workstationType: "not_set",
      pickupMethod: "not_set",
      settlement: "not_set",
      workTime: 0,
      customerId: customerTest,
      addressId: null,
      createdAt: EPOCH_TIMESTAMP,
      updatedAt: EPOCH_TIMESTAMP,
    });
    // Archived states (calendar excludes them; the archive view shows).
    const orderArchiwum = await insertOrderRow(tx, {
      name: "Zamówienie letnie (archiwalne)",
      status: "sent",
      notes: "<p>Zrealizowane i wysłane latem 2026.</p>",
      price: "640.00",
      isPricePaid: true,
      isInWarehouse: false,
      isProductOrdered: true,
      dateOfCompletion: daysFromNowUtc(-120),
      dateOfAdmission: daysFromNowUtc(-140),
      workstationType: "screen_printing",
      pickupMethod: "shipping",
      settlement: "invoice",
      workTime: 4,
      customerId: customerKowalski,
      addressId: addressGdynia,
      isArchived: true,
    });
    await insertOrderRow(tx, {
      name: "Prototyp — odrzucony",
      status: "rejected",
      notes: "<p>Prototyp folii odrzucony przez klienta — zły odcień.</p>",
      price: "0",
      isPricePaid: false,
      isInWarehouse: true,
      isProductOrdered: false,
      dateOfCompletion: daysFromNowUtc(-90),
      dateOfAdmission: daysFromNowUtc(-95),
      workstationType: "foil",
      pickupMethod: "in_person",
      settlement: "not_set",
      workTime: 1.5,
      customerId: customerNowak,
      addressId: addressGdansk,
      isArchived: true,
    });
    // The null-completion-date state (the calendar skips it).
    await insertOrderRow(tx, {
      name: "Zamówienie bez terminu realizacji",
      status: "planned",
      notes: "<p>Czeka na akceptację materiałową klienta.</p>",
      price: "320.00",
      isPricePaid: false,
      isInWarehouse: false,
      isProductOrdered: false,
      dateOfCompletion: null,
      dateOfAdmission: daysFromNowUtc(0),
      workstationType: "other",
      pickupMethod: "not_set",
      settlement: "not_set",
      workTime: 0,
      customerId: customerBluevoid,
      addressId: addressBialystok,
    });
    // Template (the task list filters names starting with "Szablon").
    const orderSzablon = await insertOrderRow(tx, {
      name: "Szablon: zamówienie masowe",
      status: "planned",
      notes:
        "<p>Szablon zamówienia powtarzalnego — 100 szt., stała kolorystyka.</p>",
      price: "2400.00",
      isPricePaid: false,
      isInWarehouse: false,
      isProductOrdered: false,
      dateOfCompletion: null,
      // Edge case: epoch admission date on the template order.
      dateOfAdmission: EPOCH_DATE,
      workstationType: "not_set",
      pickupMethod: "shipping",
      settlement: "invoice",
      workTime: 0,
      customerId: customerTemplate,
      addressId: null,
      isTemplate: true,
    });

    // 10. Order join tables — products, employees (the notifications
    //     panel's "my tasks" source), files, email messages.
    await tx.insert(orders_to_products).values([
      { orderId: orderKampania, productId: productKoszulka },
      { orderId: orderKampania, productId: productBluza },
      { orderId: orderSzpital, productId: productKoszulka },
      { orderId: orderSzpital, productId: productKoszulkaPremium },
      { orderId: orderFolia, productId: productKoszulka },
      { orderId: orderSwiateczne, productId: productKoszulka },
      { orderId: orderSwiateczne, productId: productBluza },
      { orderId: orderSwiateczne, productId: productTorba },
      { orderId: orderArchiwum, productId: productKoszulka },
      { orderId: orderSzablon, productId: productKoszulkaPremium },
    ]);

    await tx.insert(orders_to_users).values([
      { orderId: orderKampania, userId: "seed-employee-user" },
      { orderId: orderSzpital, userId: "seed-admin-user" },
      { orderId: orderSzpital, userId: "seed-employee-user" },
      { orderId: orderKubiki, userId: "seed-employee-2-user" },
      { orderId: orderFolia, userId: "seed-employee-user" },
      { orderId: orderSwiateczne, userId: "seed-admin-user" },
      { orderId: orderTargi, userId: "seed-employee-2-user" },
      { orderId: orderUnixZero, userId: "seed-employee-user" },
    ]);

    await tx.insert(orders_to_files).values([
      { orderId: orderSzpital, fileId: fileMockup },
      { orderId: orderKubiki, fileId: fileProject },
    ]);

    await tx.insert(orders_to_email_messages).values([
      { orderId: orderSzpital, emailMessageId: messageOrderRequest },
      { orderId: orderKubiki, emailMessageId: messageLongInquiry },
      { orderId: orderKampania, emailMessageId: messageComplaint },
    ]);

    // 11. Spreadsheets — the task board grids (react-spreadsheet cell
    //     shape; a negative numeric cell + an active cell as edges).
    await tx.insert(spreadsheets).values([
      {
        name: "Plan druku — kampania wiosenna",
        orderId: orderKampania,
        data: [
          [
            { value: "Produkt" },
            { value: "Kolor" },
            { value: "Rozmiar" },
            { value: "Ilość" },
          ],
          [
            { value: "Koszulka" },
            { value: "BK" },
            { value: "M" },
            { value: 25 },
          ],
          [
            { value: "Koszulka" },
            { value: "RD" },
            { value: "L" },
            { value: 15 },
          ],
          [
            { value: "Bluza" },
            { value: "SZARY MELANGE" },
            { value: "XL", active: true },
            // Edge case: negative numeric cell.
            { value: -3 },
          ],
        ] satisfies UniversalMatrix,
      },
      {
        name: "Arkusz wymiarów — koszulki",
        orderId: orderSzpital,
        data: [
          [
            { value: "Rozmiar" },
            { value: "Szer. (cm)" },
            { value: "Dł. (cm)" },
            { value: "Rezerwa (%)" },
          ],
          [{ value: "M" }, { value: 53 }, { value: 72 }, { value: 5 }],
          [{ value: "L" }, { value: 56 }, { value: 74 }, { value: 5 }],
          [{ value: "XL" }, { value: 58 }, { value: 76 }, { value: 7 }],
        ] satisfies UniversalMatrix,
      },
      // Edge case: epoch audit timestamps.
      {
        name: "Plan druku — folie",
        orderId: orderFolia,
        data: [
          [{ value: "Element" }, { value: "Sztuk" }, { value: "Status" }],
          [{ value: "Wieszak A" }, { value: 120 }, { value: "gotowe" }],
          [{ value: "Wieszak B" }, { value: 80 }, { value: "pakowanie" }],
        ] satisfies UniversalMatrix,
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
    ]);

    // 12. Expenses (example-data.json flavor; negative cost + negative
    //     item amount edges; template for continuity).
    await tx.insert(expenses).values([
      {
        name: "Farby",
        cost: "1234.12",
        expenseData: [
          { name: "pink 100ml", amount: 3 },
          { name: "black 500ml", amount: 2 },
          { name: "white 10L", amount: 1 },
        ],
        isTemplate: false,
      },
      {
        name: "Paliwo",
        cost: "300.00",
        expenseData: [{ name: "benzyna", amount: 40 }],
        isTemplate: false,
      },
      {
        name: "Koszty biurowe",
        cost: "150.00",
        expenseData: [{ name: "papier A4", amount: 5 }],
        isTemplate: false,
      },
      {
        // Edge cases: negative cost + negative item amount + epoch audit.
        name: "Reklamacja — zwrot od dostawcy",
        cost: "-49.99",
        expenseData: [{ name: "folia reklamacyjna", amount: -20 }],
        isTemplate: false,
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
      {
        name: "Szablon: zwrot kosztów",
        cost: "0.00",
        expenseData: [],
        isTemplate: true,
      },
    ]);

    // 13. Global properties (the three dev-database names kept for
    //     continuity + two new categories).
    await tx.insert(global_properties).values([
      {
        category: "size",
        name: "sizes",
        data: ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL", "5XL"],
      },
      {
        category: "color",
        name: "kolory",
        data: ["czarny", "biały", "granat", "czerwony", "zielony", "żółty"],
      },
      {
        category: "material",
        name: "materiały",
        data: ["bawełna", "poliester", "wełna", "mieszanki"],
      },
      {
        category: "packaging",
        name: "opakowania",
        data: ["karton 100", "paczka 10", "luz"],
      },
      {
        category: "region",
        name: "regiony",
        data: ["pomorskie", "śląskie", "mazowieckie", "małopolskie"],
      },
    ]);

    // 14. Chat — two DMs + one group, with message threads (one very
    //     long body; one epoch-audited message).
    const conversationAdminEmployee = await insertRow(
      tx,
      chatConversations,
      {
        kind: "dm",
        dmKey: dmKeyFor("seed-admin-user", "seed-employee-user"),
      },
      "chat conversation",
    );
    const conversationEmployeeStaff = await insertRow(
      tx,
      chatConversations,
      {
        kind: "dm",
        dmKey: dmKeyFor("seed-employee-user", "seed-employee-2-user"),
      },
      "chat conversation",
    );
    const conversationTeam = await insertRow(
      tx,
      chatConversations,
      {
        kind: "group",
        title: "ERP Core Team",
      },
      "chat conversation",
    );

    await tx.insert(chatConversationParticipants).values([
      {
        conversationId: conversationAdminEmployee,
        userId: "seed-admin-user",
      },
      {
        conversationId: conversationAdminEmployee,
        userId: "seed-employee-user",
      },
      {
        conversationId: conversationEmployeeStaff,
        userId: "seed-employee-user",
      },
      {
        conversationId: conversationEmployeeStaff,
        userId: "seed-employee-2-user",
      },
      { conversationId: conversationTeam, userId: "seed-admin-user" },
      { conversationId: conversationTeam, userId: "seed-manager-user" },
      { conversationId: conversationTeam, userId: "seed-employee-user" },
      {
        conversationId: conversationTeam,
        userId: "seed-employee-2-user",
      },
    ]);

    await tx.insert(chatMessages).values([
      {
        conversationId: conversationAdminEmployee,
        senderId: "seed-employee-user",
        body: "Cześć! Czy kampania wiosenna jest już w produkcji?",
      },
      {
        conversationId: conversationAdminEmployee,
        senderId: "seed-admin-user",
        body: "Tak, sita przygotowane i umyte — druk rusza dziś wieczorem na maszynie 2.",
      },
      {
        conversationId: conversationAdminEmployee,
        senderId: "seed-employee-user",
        // Edge case: very long chat message body (~1.2k chars).
        body: LONG_CHAT_MESSAGE,
      },
      {
        conversationId: conversationAdminEmployee,
        senderId: "seed-admin-user",
        body: "Super — wrzuć próbkę koloru do załączników zamówienia.",
      },
      {
        conversationId: conversationAdminEmployee,
        senderId: "seed-employee-user",
        body: "Zrobione, próbka w załączniku. Jak będziesz mieć chwilę, zatwierdź formalnie.",
      },
      {
        conversationId: conversationEmployeeStaff,
        senderId: "seed-employee-2-user",
        body: "Pytanie o folię — wieszacze reklamowe, kiedy będą gotowe?",
      },
      {
        conversationId: conversationEmployeeStaff,
        senderId: "seed-employee-user",
        body: "Jutro po obiedzie. Pakowanie i wysyłka od razu.",
      },
      {
        conversationId: conversationEmployeeStaff,
        senderId: "seed-employee-2-user",
        // Edge case: epoch audit timestamp (the thread shows 1970-01-01).
        body: "Dziękuję! A może można dołożyć 10 sztuk z zapasu?",
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
      {
        conversationId: conversationEmployeeStaff,
        senderId: "seed-employee-user",
        body: "Jasne, dopakuję — magazyn ma rezerwę.",
      },
      {
        conversationId: conversationTeam,
        senderId: "seed-admin-user",
        body: "Zapraszam na spotkanie planistyczne — jutro 10:00, salka.",
      },
      {
        conversationId: conversationTeam,
        senderId: "seed-manager-user",
        body: "Będę. Przygotuję raport miesięczny i stan magazynu.",
      },
      {
        conversationId: conversationTeam,
        senderId: "seed-employee-user",
        body: "Ja też. Mam pytanie o stan bawełny — czy starczy na 2 tygodnie?",
      },
      {
        conversationId: conversationTeam,
        senderId: "seed-employee-2-user",
        body: "Bawełny starczy na 2 tygodnie, resztę zamówimy w piątek.",
      },
      {
        conversationId: conversationTeam,
        senderId: "seed-admin-user",
        // Edge case: very long chat message body (meeting agenda).
        body: LONG_GROUP_MESSAGE,
      },
      {
        conversationId: conversationTeam,
        senderId: "seed-manager-user",
        body: "Dotrzymajmy terminów — klient czeka na wycenę od wtorku.",
      },
    ]);
  });

  // Post-seed counts (the idempotency proof — same on every run).
  const counts: Record<string, number> = {};
  for (const table of COUNTED_TABLES) {
    counts[table] = await countTable(db, table);
  }

  return {
    counts,
    truncatedTables: SEED_FEATURE_TABLES,
    upsertedUserIds: SEED_USERS.map((user) => user.id),
    durationMs: Date.now() - startedAt,
  };
}

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Insert one row and return its id. `table`/`values` are typed loosely at
 * this boundary (the seed inserts into 20 tables; the two casts below are
 * the single escape hatch) — the FK graph, NOT NULLs and varchar budgets
 * are enforced by Postgres itself inside the same transaction, so bad
 * data fails the whole seed loudly instead of half-landing. Orders get
 * the typed wrapper below ($inferInsert) because they carry the most
 * columns.
 */
async function insertRow(
  tx: SeedTransaction,
  table: PgTable,
  values: Record<string, unknown>,
  label = "row",
): Promise<number> {
  const rows = (await tx
    .insert(table)
    .values(values as never)
    .returning()) as Array<{ id: number }>;
  const first = rows[0];
  if (!first) {
    throw new Error(`seed insert returned no id for the ${label}`);
  }
  return first.id;
}

/** Insert one order (typed via $inferInsert) and return its id. */
function insertOrderRow(
  tx: SeedTransaction,
  values: typeof orders.$inferInsert,
): Promise<number> {
  return insertRow(tx, orders, values, "order");
}

/**
 * Fill a seeded email message's `thread_key` with the CANONICAL
 * derivation (features/email-message/src/threading.ts — the same module
 * transfer.ts fills at sync and the compose send path will use), computed
 * from the row's own threading fields. Seeded threads are therefore
 * coherent BY CONSTRUCTION: root and replies agree exactly as the live
 * pipeline would compute them (firstReference ?? ownMessageId ??
 * normalizeSubject). Messages without refs/messageId (the seeded draft)
 * exercise the normalizeSubject fallback branch on purpose.
 */
function withThreadKey<M extends ThreadKeyInput>(
  message: M,
): M & { threadKey: string | null } {
  return { ...message, threadKey: deriveThreadKey(message) };
}

/** Raw count for one table (one justified cast — see stage report). */
async function countTable(db: DB, table: string): Promise<number> {
  const rows = (await db.execute(
    sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)}`,
  )) as unknown as Array<{ n: number }>;
  return rows[0]?.n ?? 0;
}
