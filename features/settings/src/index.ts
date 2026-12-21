// @bluevoid/settings — application settings.
//
// The settings PAGES land with a later step 2 stage (settings group);
// stage D ports here only the mail-credential management procedures the
// legacy `settings` router carried over @bluevoid/email's tables
// (getAllMailCredentials / createMailCredential / deleteMailCredential;
// the `randomNumber` WebSocket subscription is out of step-2 scope).
// The later settings stage extends this router with the rest.
export * from "./router";