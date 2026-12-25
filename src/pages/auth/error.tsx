import Button from "@/components/ui/Button";
import { env } from "@/env";
import useTranslation from "@/hooks/useTranslation";
import { signIn, signOut, useSession } from "next-auth/react";
import { useRouter } from "next/router";
import { useEffect } from "react";

function clearLocalData() {
  const user_theme = localStorage.get("user-theme");
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("user-theme", user_theme);
}

function AuthErrorPage() {
  const t = useTranslation();
  const { status } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (status === "unauthenticated") {
      console.log(status);
      void signIn();
    } else if (status === "authenticated") {
      void router.push("/");
    }
  }, [status]);

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center">
      <div className="flex max-w-lg flex-col gap-4 rounded border border-stone-600 border-solid bg-stone-800 p-8">
        <img
          src="/logo.png"
          alt="BlueVoid ERP"
          className="object-scale-down"
        />
        {/* The card paints dark stone under BOTH themes (verbatim legacy);
            every text node on it carries its own light color so it stays
            readable when the light palette makes the inherited foreground
            dark — the PC3 sign-in fix, extended to the paragraphs (TODO
            PC4). Element-level, not card-level: PC3's record on why. */}
        <h3 className="text-center text-stone-100">
          {env.NEXT_PUBLIC_ORGANIZATION_NAME}
        </h3>
        <p className="text-stone-100">{t.sign_in_error}</p>
        <Button
          size="xl"
          onClick={() => {
            clearLocalData();
            signOut({ callbackUrl: "/" }).catch(console.log);
            setTimeout(() => {
              void signIn();
            }, 1);
          }}
        >
          {t.sign_in}
        </Button>
        <Button
          size="xl"
          onClick={() => {
            clearLocalData();
            signOut({ callbackUrl: "/" }).catch(console.log);
          }}
        >
          {t.home}
        </Button>
      </div>
    </div>
  );
}

export default AuthErrorPage;
