import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-header";

export default function JoinLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="absolute inset-x-0 top-0">
        <AppHeader />
      </div>
      {children}
    </>
  );
}
