import { env } from "@/env";
import useTranslation from "@/hooks/useTranslation";
import type {
  GetServerSidePropsContext,
  InferGetServerSidePropsType,
} from "next";
import Link from "next/link";
import { useRouter } from "next/router";

export default function VerifyRequestPage(
  props: InferGetServerSidePropsType<typeof getServerSideProps>,
) {
  const { host } = props;
  const t = useTranslation();
  const router = useRouter();
  const lang = router.locale;

  const check_your_email =
    lang === "pl" ? "Sprawdź swoją pocztę." : "Check your email";
  const sign_in_link =
    lang === "pl"
      ? "Link do logowania został wysłany na twój adres e-mail."
      : "A sign in link has been sent to your email address.";

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center">
      {/* dark card under both themes: explicit light text (TODO PC4,
          PC3's pattern). The card is a fixed 30rem wide, which overflows
          a phone viewport (measured: a 375px window clipped the card's
          sides and the paragraph lines); max-w-full keeps the desktop
          size and lets narrow screens shrink the card. */}
      <div className="flex w-[30rem] max-w-full flex-col gap-4 rounded border border-stone-600 border-solid bg-stone-800 p-8">
        <img
          src="/logo.png"
          alt="BlueVoid ERP"
          className="object-scale-down"
        />
        <h3 className="text-center text-stone-100">
          {t.sign_in} {t.to} {env.NEXT_PUBLIC_ORGANIZATION_NAME}
        </h3>
        <h1 className="text-stone-100">{check_your_email}</h1>
        <p className="text-stone-100">{sign_in_link}</p>
        <p className="text-stone-100">
          <Link href={"/"}>{host}</Link>
        </p>
      </div>
    </div>
  );
}

export function getServerSideProps(context: GetServerSidePropsContext) {
  if (env.NEXT_PUBLIC_DEMO) {
    return {
      redirect: {
        destination:
          "http://localhost:3000/api/auth/callback/email?token=testuser&email=noreply%40shirterp.eu",
      },
    };
  }

  return {
    props: {
      host: context.req.headers.host,
    },
  };
}
