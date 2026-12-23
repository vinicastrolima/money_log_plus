import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppTutorial } from "@/components/app-tutorial";
import { DataProvider } from "@/components/data-provider";
import { bankAccess } from "@/lib/pluggy/access";
import { Nav } from "@/components/nav";
import { NotificationInvite } from "@/components/notification-center";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const access = bankAccess(user.id);
  return (
    <DataProvider bankAccess={access}>
      <div className="flex min-h-dvh flex-col bg-background pl-(--safe-left) pr-(--safe-right) md:flex-row">
        <a
          href="#conteudo-principal"
          className="fixed left-4 top-3 z-[80] -translate-y-20 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-lg transition-transform focus:translate-y-0 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
        >
          Pular para o conteúdo
        </a>
        <Nav userId={user.id} userEmail={user.email} showBank={access !== "forbidden"} />
        <main
          id="conteudo-principal"
          tabIndex={-1}
          className="flex min-w-0 flex-auto flex-col outline-none md:flex-1"
        >
          <div className="app-content mx-auto flex w-full min-w-0 max-w-[90rem] grow flex-col">
            <NotificationInvite userId={user.id} />
            {children}
          </div>
        </main>
        <AppTutorial userKey={user.email} />
      </div>
    </DataProvider>
  );
}
