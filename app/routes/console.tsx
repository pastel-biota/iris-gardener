import { FlowerIcon, LogOutIcon, ScrollTextIcon, ServerIcon, UserIcon } from "lucide-react";
import { Link, Navigate, Outlet, redirect } from "react-router";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  IrisClientProvider,
  clearSession,
  getSession,
  useClientForSession,
  useSession,
} from "~/lib/session";

export function clientLoader() {
  if (!getSession()) throw redirect("/login");
  return null;
}

export default function ConsoleLayout() {
  const session = useSession();
  const client = useClientForSession(session);

  // The session can disappear while the page is open (logout, or a 401 from Iris).
  if (!session || !client) return <Navigate to="/login" replace />;

  return (
    <IrisClientProvider value={client}>
      <div className="flex min-h-svh flex-col">
        <header className="bg-background/95 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-30 border-b backdrop-blur">
          <div className="flex h-14 items-center gap-3 px-4">
            <FlowerIcon className="size-5" />
            <span className="font-semibold">Iris Gardener</span>
            <span className="text-muted-foreground hidden items-center gap-1.5 truncate text-sm sm:flex">
              <ServerIcon className="size-3.5" />
              {session.origin}
            </span>
            <div className="ml-auto flex items-center gap-1">
              <Button variant="ghost" size="sm" asChild>
                <Link to="/harness">
                  <ScrollTextIcon />
                  Harness
                </Link>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <UserIcon />
                    {session.username}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                    {session.origin}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={clearSession}>
                    <LogOutIcon />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>
        <Outlet />
      </div>
    </IrisClientProvider>
  );
}
