import { createTransport } from "nodemailer"

import { env } from "@/server/env"

/**
 * Magic-link email sender, ported from the legacy app's
 * `src/server/auth/email.ts` (NextAuth EmailProvider's
 * `sendVerificationRequest`).
 *
 * Carried over 1:1: the nodemailer transport built from the
 * `EMAIL_SERVER_*` env, the pl/en subject and bodies (language detected
 * from the link URL the legacy way — `${host}/en` in the URL means
 * English, Polish is the default), the invisible-hyperlink-safe HTML
 * template with the BlueVoid logo, and the rejected/pending failure
 * check.
 *
 * Deviations:
 * - The legacy template read the brand color from the NextAuth theme
 *   object (`theme.brandColor`, set to "#3355ff" in legacy
 *   `src/server/auth/index.ts`); Better Auth's magicLink plugin passes
 *   no theme, so the color is inlined at its legacy value.
 * - The organization name comes from `ORGANIZATION_NAME` (legacy
 *   `NEXT_PUBLIC_ORGANIZATION_NAME`, same default).
 * - The legacy `console.log(host)` debug line is dropped.
 */
export async function sendMagicLinkEmail({
  email,
  url,
}: {
  email: string
  url: string
}) {
  const { host } = new URL(url)
  const lang = url.indexOf(`${host}/en`) !== -1 ? "en" : "pl"

  const transport = createTransport({
    host: env.EMAIL_SERVER_HOST,
    port: Number.parseInt(env.EMAIL_SERVER_PORT ?? "", 10),
    auth: {
      user: env.EMAIL_SERVER_USER,
      pass: env.EMAIL_SERVER_PASSWORD,
    },
  })

  const result = await transport.sendMail({
    to: email,
    from: env.EMAIL_FROM,
    subject:
      lang === "pl"
        ? `Zaloguj się do ${env.ORGANIZATION_NAME}`
        : `Sign in to ${env.ORGANIZATION_NAME}`,
    text: text({ url, lang }),
    html: html({ url, lang }),
  })

  // nodemailer 7+ types `pending` as optional; legacy had
  // `string[]`. `?? []` keeps the legacy rejected/pending failure check.
  const failed = result.rejected.concat(result.pending ?? []).filter(Boolean)
  if (failed.length) {
    throw new Error(`Email(s) (${failed.join(", ")}) could not be sent`)
  }
}

/**
 * Email HTML body
 * Insert invisible space into domains from being turned into a hyperlink by email
 * clients like Outlook and Apple mail, as this is confusing because it seems
 * like they are supposed to click on it to sign in.
 *
 * @note We don't add the email address to avoid needing to escape it, if you do, remember to sanitize it!
 */
function html(params: { url: string; lang: "en" | "pl" }) {
  const { url, lang } = params

  // Legacy theme.brandColor (src/server/auth/index.ts) — Better Auth's
  // magicLink plugin passes no theme object.
  const brandColor = "#3355ff"

  return `
<body style="background: #141213;">
  <table width="100%" border="0" cellspacing="20" cellpadding="0" 
    style="background: #141213; max-width: 600px; margin: auto; padding:42px 0; border-radius: 10px;">
    <tr>
      <td align="center" style="padding: 10px 0px">
        <img src="${new URL(url).origin}/logo.png" alt="BlueVoid ERP"
        >
      </td>
    </tr>
    <tr>
      <td align="center"
        style="padding: 10px 0px; font-size: 22px; font-family: Helvetica, Arial, sans-serif; color: #eee;">
        ${
          lang === "pl"
            ? `Zaloguj się do organizacji <strong>${env.ORGANIZATION_NAME}</strong>`
            : `Sign in to organization <strong>${env.ORGANIZATION_NAME}</strong>`
        }
      </td>
    </tr>
    <tr>
      <td align="center" style="padding: 20px 0;">
        <table border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td align="center" style="border-radius: 5px;" bgcolor="${brandColor}"><a href="${url}"
                target="_blank"
                style="font-size: 18px; font-family: Helvetica, Arial, sans-serif; color: #eee; text-decoration: none; border-radius: 5px; padding: 10px 20px; display: inline-block; font-weight: bold;">${
                  lang === "pl" ? "Zaloguj" : "Sign in"
                }</a></td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center"
        style="padding: 0px 0px 10px 0px; font-size: 16px; line-height: 22px; font-family: Helvetica, Arial, sans-serif; color: #eee;">
        ${
          lang === "pl"
            ? "Jeśli nie żądałeś/łaś tego e-maila, możesz go bezpiecznie zignorować."
            : "If you did not request this email you can safely ignore it."
        }
      </td>
    </tr>
  </table>
</body>
`
}

/** Email Text body (fallback for email clients that don't render HTML, e.g. feature phones) */
function text({ url, lang }: { url: string; lang: "en" | "pl" }) {
  if (lang === "pl") {
    return `Zaloguj się do organizacji ${env.ORGANIZATION_NAME}\n${url}\n\n`
  }

  return `Sign in to organization ${env.ORGANIZATION_NAME}\n${url}\n\n`
}
