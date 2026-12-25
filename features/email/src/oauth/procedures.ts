// Step 6.4 stage S11 (docs/step6-email-modernization-plan.md §5.1 gate 3,
// §7 row S11 "flag-gated procedures"): the `email.google.status` query —
// the flag-gated OAuth procedure surface the settings UI (S15) reads to
// render the Connect/Connected state.
//
// Gates (recorded):
// - employeeProcedure (the package-wide role gate — session + role
//   middleware runs BEFORE the handler, like every procedure here);
// - the §5.1 flag gate INSIDE the handler, BEFORE any DB work: with the
//   wiring off the procedure refuses FORBIDDEN ("the oauth procedures
//   refuse (FORBIDDEN)") — typed and loud, never silent;
// - credential scoping through the caller's assignments (the S2
//   existence-hiding rule — foreign/unknown ids are NOT_FOUND, the
//   message verbatim; the send.ts step-1 lookup shape, no protocol
//   filter — S2 decision 4).
//
// Non-leak (§3.5 precedent, applied to tokens): the response carries
// only the derived connection state — the token row's `expiresAt` is the
// ONE token-table column read (./store.ts getGoogleCredentialStatus
// selects it alone); no token material exists in any browser-facing
// payload (the table is unreachable by every other router query).
import { employeeProcedure, router } from "@bluevoid/trpc";
import { TRPCError } from "@trpc/server";

import { googleStatusZodSchema } from "../validator";
import { isGoogleOAuthEnabled } from "./google";
import { getGoogleCredentialStatus } from "./store";

export const googleOauthRouter = router({
  status: employeeProcedure
    .input(googleStatusZodSchema)
    .query(async ({ ctx, input }) => {
      // §5.1 gate 3: flag off ⇒ FORBIDDEN before any DB work.
      if (!isGoogleOAuthEnabled()) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Google OAuth is not enabled on this server",
        });
      }
      return getGoogleCredentialStatus(ctx.session.user.id, input.credentialId);
    }),
});