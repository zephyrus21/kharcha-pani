import { AppHeader } from "@/components/app-header";
import NotFound from "./(app)/not-found";

// Addresses that match no page render outside the (app) layout.
export default function RootNotFound() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-[28rem] flex-col overflow-x-clip">
      <AppHeader />
      <NotFound />
    </div>
  );
}
