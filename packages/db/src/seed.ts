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
// 1. IDEMPOTENCY: truncate-then-insert for the 19 feature tables, upsert
//    for `user`. Chosen over upsert-everything because:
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
//    NOT truncated), so a plain TRUNCATE fails loudly if that ever stops
//    being true — CASCADE would silently widen the blast radius.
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
//    `noreply@shirterp.eu` user is the codebase's own fixed DEMO-mode
//    address (apps/web SigninPage DEMO_EMAIL) — pre-seeded with a
//    non-normal role so stage 6.2's DEMO sign-in (whose fixed-email user
//    would otherwise land as "normal" and be denied a session by the
//    role gate) works out of the box.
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
//   email_messages.date, and metadata created_at/updated_at on one row of
//   every metadata-bearing feature table plus the seeded users. The
//   auth tables' timestamps are deliberately untouched (decision 2).
// - NEGATIVE NUMBERS: products.unit_price (-25.00), expenses.cost
//   (-49.99) + a negative expenseData amount, orders.price ("-199.99",
//   varchar) + orders.workTime (-2.5), files.size (-1),
//   email_messages.messageUid (-5), and a negative numeric spreadsheet
//   cell. Inapplicable recorded in the stage report: no quantity column
//   exists anywhere in the schema; email_credentials.port was left
//   positive (a port is not a price/quantity/amount).

import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import type { UniversalMatrix } from "@bluevoid/spreadsheet/schema";

import {
  addresses,
  chatConversationParticipants,
  chatConversations,
  chatMessages,
  customers,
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
 * Seed the database: truncate the 19 feature tables, upsert the 7 seed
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
    const addressLong = await insertRow(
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
    const productKubek = await insertRow(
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
    const productTemplate = await insertRow(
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
    // Edge case: epoch audit timestamps.
    const fileDesign = await insertRow(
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

    // 8. Email messages (order-linked for OrderMessagesView; epoch date
    //    + negative uid edges; long html/text bodies).
    const messageOrderRequest = await insertRow(
      tx,
      email_messages,
      {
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
      },
      "email message",
    );
    // Edge cases: epoch date + very long html/text bodies.
    const messageLongInquiry = await insertRow(
      tx,
      email_messages,
      {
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
        createdAt: EPOCH_TIMESTAMP,
        updatedAt: EPOCH_TIMESTAMP,
      },
      "email message",
    );
    // Edge case: negative message uid.
    const messageComplaint = await insertRow(
      tx,
      email_messages,
      {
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
      },
      "email message",
    );
    // The message with attachments (join table + messageFileId).
    const messageGraphics = await insertRow(
      tx,
      email_messages,
      {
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
      },
      "email message",
    );

    await tx.insert(email_messages_to_files).values([
      { emailMessageId: messageGraphics, fileId: fileMockup },
      { emailMessageId: messageGraphics, fileId: fileInvoice },
    ]);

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
    const orderPrototyp = await insertOrderRow(tx, {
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
    const orderBezTerminu = await insertOrderRow(tx, {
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

/** Raw count for one table (one justified cast — see stage report). */
async function countTable(db: DB, table: string): Promise<number> {
  const rows = (await db.execute(
    sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)}`,
  )) as unknown as Array<{ n: number }>;
  return rows[0]?.n ?? 0;
}
