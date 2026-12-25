// welcomeData.tsx — the single source for the 6.6 guide's section table:
// id, icon, route and i18n accessors per section. The NAVIGATION_TARGETS
// pattern (lib/shortcuts/shortcuts.ts) is the source: the dialog renders
// THIS table, so the index can never drift from the content (the i18n
// accessors are typed at compile time against the dictionary).
//
// ORDER (recorded 6.6): overview first, then the ten Alt+digit sections in
// the 6.9 shortcut order (the operator's list — tasks … SVG editor), then
// the secondary surfaces (warehouse, users, global properties), then access
// (sign-in) and the hidden barcode scanner. Every page in routeTree.gen.ts
// is covered by a section (the coverage table is in the stage report).
//
// SHAPE: a discriminated union — the overview carries body+points, every
// page section carries description+actions. The dialog branches on `kind`,
// so no runtime shape checks.
//
// Icon deviations from the nav rail (recorded): the rail's `user` entry
// carries IconBell (a legacy placeholder); the guide uses IconUsers (what it
// is). global properties has no nav entry — the settings page's button icon
// (IconSettings) would collide with the settings row, so the guide uses
// IconListDetails.
import {
  IconBarcode,
  IconBoxSeam,
  IconCalendar,
  IconChecklist,
  IconCrown,
  IconHome,
  IconListDetails,
  IconLogin,
  IconMail,
  IconMessageCircle2,
  IconPaint,
  IconSettings,
  IconShoppingCart,
  IconShirt,
  IconUser,
  IconUsers,
} from "@tabler/icons-react"

import type { TranslationDictionary } from "@bluevoid/i18n"

import type TablerIconType from "@/types/TablerIconType"

interface WelcomeSectionBase {
  /** The i18n key under `welcome.sections.*` (or `welcome.overview`). */
  readonly id: string
  readonly Icon: TablerIconType
  readonly title: (t: TranslationDictionary) => string
}

/** The opening section: how the app fits together (no route). */
export interface WelcomeOverviewSection extends WelcomeSectionBase {
  readonly kind: "overview"
  readonly href: null
  readonly body: (t: TranslationDictionary) => string
  readonly points: (t: TranslationDictionary) => readonly string[]
}

/** A page section: what the page does + its key actions. */
export interface WelcomePageSection extends WelcomeSectionBase {
  readonly kind: "page"
  /** Where "Open page" navigates; null = no in-app route (sign-in). */
  readonly href: string | null
  readonly description: (t: TranslationDictionary) => string
  readonly actions: (t: TranslationDictionary) => readonly string[]
}

export type WelcomeSection = WelcomeOverviewSection | WelcomePageSection

export const WELCOME_SECTIONS: readonly WelcomeSection[] = [
  {
    kind: "overview",
    id: "overview",
    Icon: IconHome,
    href: null,
    title: (t) => t.welcome.overview.title,
    body: (t) => t.welcome.overview.body,
    points: (t) => t.welcome.overview.points,
  },
  {
    kind: "page",
    id: "tasks",
    Icon: IconChecklist,
    href: "/erp/task",
    title: (t) => t.welcome.sections.tasks.title,
    description: (t) => t.welcome.sections.tasks.description,
    actions: (t) => t.welcome.sections.tasks.actions,
  },
  {
    kind: "page",
    id: "customers",
    Icon: IconUser,
    href: "/erp/customer",
    title: (t) => t.welcome.sections.customers.title,
    description: (t) => t.welcome.sections.customers.description,
    actions: (t) => t.welcome.sections.customers.actions,
  },
  {
    kind: "page",
    id: "orders",
    Icon: IconCrown,
    href: "/erp/order",
    title: (t) => t.welcome.sections.orders.title,
    description: (t) => t.welcome.sections.orders.description,
    actions: (t) => t.welcome.sections.orders.actions,
  },
  {
    kind: "page",
    id: "products",
    Icon: IconShirt,
    href: "/erp/product",
    title: (t) => t.welcome.sections.products.title,
    description: (t) => t.welcome.sections.products.description,
    actions: (t) => t.welcome.sections.products.actions,
  },
  {
    kind: "page",
    id: "expenses",
    Icon: IconShoppingCart,
    href: "/erp/expense",
    title: (t) => t.welcome.sections.expenses.title,
    description: (t) => t.welcome.sections.expenses.description,
    actions: (t) => t.welcome.sections.expenses.actions,
  },
  {
    kind: "page",
    id: "calendar",
    Icon: IconCalendar,
    href: "/erp/calendar",
    title: (t) => t.welcome.sections.calendar.title,
    description: (t) => t.welcome.sections.calendar.description,
    actions: (t) => t.welcome.sections.calendar.actions,
  },
  {
    kind: "page",
    id: "chat",
    Icon: IconMessageCircle2,
    href: "/erp/chat",
    title: (t) => t.welcome.sections.chat.title,
    description: (t) => t.welcome.sections.chat.description,
    actions: (t) => t.welcome.sections.chat.actions,
  },
  {
    kind: "page",
    id: "email",
    Icon: IconMail,
    href: "/erp/email",
    title: (t) => t.welcome.sections.email.title,
    description: (t) => t.welcome.sections.email.description,
    actions: (t) => t.welcome.sections.email.actions,
  },
  {
    kind: "page",
    id: "settings",
    Icon: IconSettings,
    href: "/erp/settings",
    title: (t) => t.welcome.sections.settings.title,
    description: (t) => t.welcome.sections.settings.description,
    actions: (t) => t.welcome.sections.settings.actions,
  },
  {
    kind: "page",
    id: "svg_editor",
    Icon: IconPaint,
    href: "/erp/svg-editor",
    title: (t) => t.welcome.sections.svg_editor.title,
    description: (t) => t.welcome.sections.svg_editor.description,
    actions: (t) => t.welcome.sections.svg_editor.actions,
  },
  {
    kind: "page",
    id: "warehouse",
    Icon: IconBoxSeam,
    href: "/erp/warehouse",
    title: (t) => t.welcome.sections.warehouse.title,
    description: (t) => t.welcome.sections.warehouse.description,
    actions: (t) => t.welcome.sections.warehouse.actions,
  },
  {
    kind: "page",
    id: "users",
    Icon: IconUsers,
    href: "/erp/user",
    title: (t) => t.welcome.sections.users.title,
    description: (t) => t.welcome.sections.users.description,
    actions: (t) => t.welcome.sections.users.actions,
  },
  {
    kind: "page",
    id: "global_properties",
    Icon: IconListDetails,
    href: "/erp/global-properties",
    title: (t) => t.welcome.sections.global_properties.title,
    description: (t) => t.welcome.sections.global_properties.description,
    actions: (t) => t.welcome.sections.global_properties.actions,
  },
  {
    kind: "page",
    id: "sign_in",
    Icon: IconLogin,
    href: null,
    title: (t) => t.welcome.sections.sign_in.title,
    description: (t) => t.welcome.sections.sign_in.description,
    actions: (t) => t.welcome.sections.sign_in.actions,
  },
  {
    kind: "page",
    id: "barcode",
    Icon: IconBarcode,
    href: "/erp/barcode/scanner",
    title: (t) => t.welcome.sections.barcode.title,
    description: (t) => t.welcome.sections.barcode.description,
    actions: (t) => t.welcome.sections.barcode.actions,
  },
]