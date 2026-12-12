import type { ReactNode } from "react";
import { useAuth } from "../auth/AuthProvider";
import { formatDate } from "../pages/customer/claimDisplay";
import { AccountHeader } from "./Header";
import "./AppShell.css";

/** The Liability Handler pages: the same yellow Aviva header as the customer pages, full width. */
export function AppShell({ children, headerExtra }: { children: ReactNode; headerExtra?: ReactNode }) {
  const { profile } = useAuth();
  const details: [string, string][] = [
    ["Handler ID", profile?.account_id ?? "—"],
    ["Role", "Liability Handler"],
    ["Member since", formatDate(profile?.created_at ?? null)],
  ];

  return (
    <div className="shell">
      <AccountHeader name={profile?.full_name ?? null} email={profile?.email} avatarUrl={profile?.avatar_url}
        details={details}>
        {headerExtra}
      </AccountHeader>
      <main className="shell-main">{children}</main>
    </div>
  );
}
