/**
 * The structural context contract every feature router builds on.
 *
 * The app (apps/web) creates the concrete context: its Better Auth
 * session (see apps/web/src/server/session.ts) is assignable to
 * `TrpcContext`, while feature packages never import the app — they only
 * see this shape. Legacy equivalent: `createTRPCContext` in
 * src/server/api/trpc.ts (`{ session: Session | null }`, next-auth).
 */
export type TrpcContextSessionUser = {
  id: string;
  /**
   * The role rides the session as a Better Auth user additional field.
   * Better Auth infers additional fields as optional and the database
   * column is nullable, so the value is `string | null | undefined` in
   * practice — the role middleware denies any falsy role. The database
   * remains the source of truth — see the admin middleware's re-check
   * in ./trpc.ts.
   */
  role?: string | null;
};

export type TrpcContext = {
  session: { user: TrpcContextSessionUser } | null;
};