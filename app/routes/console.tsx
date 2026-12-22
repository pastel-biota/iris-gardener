import { FlowerIcon, LogOutIcon, ServerIcon, UserIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, Outlet, redirect } from "react-router";

import { CameraPanel } from "~/components/camera-panel";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { UploadDropTarget, UploadMenu } from "~/components/upload-menu";
import { UploadPanel } from "~/components/upload-panel";
import { loadConfig } from "~/lib/config";
import { camera } from "~/lib/ptp/camera";
import {
  IrisClientProvider,
  clearSession,
  getSession,
  useClientForSession,
  useSession,
} from "~/lib/session";
import { UploadQueueProvider } from "~/lib/uploads";

export async function clientLoader() {
  await loadConfig();
  if (!getSession()) throw redirect("/login");
  return null;
}

export default function ConsoleLayout() {
  const session = useSession();
  const client = useClientForSession(session);
  const [cameraOpen, setCameraOpen] = useState(false);

  useEffect(() => () => void camera.disconnect(), []);

  // The session can disappear while the page is open (logout, or a 401 from Iris).
  if (!session || !client) return <Navigate to="/login" replace />;

  return (
    <IrisClientProvider value={client}>
      <UploadQueueProvider>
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
                <UploadMenu onOpenCamera={() => setCameraOpen(true)} />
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
          <div className="flex flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <Outlet />
            </div>
            {cameraOpen && <CameraPanel onClose={() => setCameraOpen(false)} />}
          </div>
          <UploadPanel />
          <UploadDropTarget />
        </div>
      </UploadQueueProvider>
    </IrisClientProvider>
  );
}
