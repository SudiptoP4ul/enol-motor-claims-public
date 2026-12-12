import { useAuth } from "../../auth/AuthProvider";
import { AccountHeader } from "../../components/Header";
import { vehicleName, type CustomerProfile } from "../../lib/api";
import { formatDate } from "./claimDisplay";

interface Props {
  customer?: CustomerProfile;
  onEditProfile?: () => void; // missing until set-up is complete
}

/** The customer's header: account details, policies and vehicles in the menu. */
export function CustomerHeader({ customer, onEditProfile }: Props) {
  const { profile } = useAuth();
  // Before set-up we only know the Google account, so show its details.
  const vehicles = customer?.setup_complete ? customer.policies : [];

  const details: [string, string][] = [
    ["Member since", formatDate(customer?.member_since ?? profile?.created_at ?? null)],
    ["Customer ID", customer?.customer_id ?? profile?.account_id ?? "—"],
    ["Insured vehicles", vehicles.length ? String(vehicles.length) : "Not set up yet"],
    // One row per vehicle: its policy number and cover.
    ...vehicles.map((v): [string, string] => [vehicleName(v), `${v.policy_number} · ${v.cover_type}`]),
  ];

  return (
    <AccountHeader
      name={customer?.full_name ?? profile?.full_name ?? null}
      email={customer?.email ?? profile?.email}
      avatarUrl={customer?.avatar_url ?? profile?.avatar_url}
      details={details}
      onEditProfile={onEditProfile}
    />
  );
}
