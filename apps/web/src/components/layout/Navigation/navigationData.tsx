import {
  IconArchive,
  IconBell,
  IconBoxSeam,
  IconCalendar,
  IconChecklist,
  IconCrown,
  IconMail,
  IconMessageCircle2,
  IconPaint,
  IconSettings,
  IconShirt,
  IconShoppingCart,
  IconUser,
} from "@tabler/icons-react"

import type TablerIconType from "@/types/TablerIconType"

export interface NavigationData {
  label: string
  Icon: TablerIconType
  href: string
  entryName: string
  gradient?: { from: string; to: string; deg: number }
  debug?: boolean
}

const navigationData: { [key: string]: NavigationData } = {
  calendar: {
    label: "Kalendarz",
    Icon: IconCalendar,
    href: "/erp/calendar",
    entryName: "calendar",
    gradient: { from: "#099268", to: "#66A80F", deg: 105 },
  },
  order: {
    label: "Zamówienia",
    Icon: IconCrown,
    href: "/erp/order",
    entryName: "order",
    gradient: { from: "#3B5BDB", to: "#0C8599", deg: 105 },
  },
  warehouse: {
    label: "Magazyn",
    Icon: IconBoxSeam,
    href: "/erp/warehouse",
    entryName: "warehouse",
    gradient: { from: "#9C36B5", to: "#E03131", deg: 105 },
  },
  email: {
    label: "Maile",
    Icon: IconMail,
    href: "/erp/email",
    entryName: "email",
    gradient: { from: "#E8590C", to: "#F08C00", deg: 105 },
  },
  expense: {
    label: "Wydatki",
    Icon: IconShoppingCart,
    href: "/erp/expense",
    entryName: "expense",
    gradient: { from: "#E03131", to: "#E8590C", deg: 105 },
  },
  task: {
    label: "Zadania",
    Icon: IconChecklist,
    href: "/erp/task",
    entryName: "task",
    gradient: { from: "#099268", to: "#66A80F", deg: 105 },
  },
  chat: {
    label: "Czaty",
    Icon: IconMessageCircle2,
    href: "/erp/chat",
    entryName: "chat",
    gradient: { from: "#1098AD", to: "#099268", deg: 105 },
  },
  // Key MUST equal entryName / the route's last segment: Navigation.tsx
  // resolves the brand row with `navigationData[pathname.split("/")[2]]`,
  // so a key of "svgEditor" fell through to the fallback entry (logo icon +
  // default teal) on /erp/svg-editor while every sibling section resolved.
  "svg-editor": {
    label: "Edytor SVG",
    Icon: IconPaint,
    href: "/erp/svg-editor",
    entryName: "svg-editor",
    gradient: { from: "#0B7285", to: "#66A80F", deg: 105 },
  },
  "order-archive": {
    label: "Archiwum",
    Icon: IconArchive,
    href: "/erp/order-archive",
    entryName: "orders-archive",
    debug: true,
  },
  product: {
    label: "Produkty",
    Icon: IconShirt,
    href: "/erp/product",
    entryName: "product",
    gradient: { from: "#9C36B5", to: "#E03131", deg: 105 },
  },
  customer: {
    label: "Klienci",
    Icon: IconUser,
    href: "/erp/customer",
    entryName: "customer",
    gradient: { from: "#E8590C", to: "#F08C00", deg: 105 },
  },
  admin: {
    label: "Admin",
    Icon: IconBell,
    href: "/erp",
    entryName: "admin",
    debug: true,
  },
  user: {
    label: "Pracownicy",
    Icon: IconBell,
    href: "/erp/user",
    entryName: "user",
    debug: true,
  },
  settings: {
    label: "Ustawienia",
    Icon: IconSettings,
    href: "/erp/settings",
    entryName: "settings",
    debug: true,
  },
}

export default navigationData
