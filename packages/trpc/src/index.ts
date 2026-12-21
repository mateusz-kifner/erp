// @bluevoid/trpc — the shared tRPC v11 core of the monorepo.
//
// One initTRPC instance for the app AND every feature router (feature
// packages must not depend on apps/web), the legacy procedure middleware
// (normal/employee/manager/admin), the generic search/CRUD procedure
// factories and the small server-side zod/type primitives the feature
// validators share.
export * from "./context";
export * from "./types";
export * from "./trpc";
export * from "./procedures";