import { currentLiability, type HandlerClaim, type Liability } from "../../lib/api";

export type StatusFilter = "open" | "decided" | "all";
export type ValueFilter = "any" | "10k+" | "5k-10k" | "under5k" | "unknown";
export type SortOrder = "priority" | "newest" | "value" | "customer-asc" | "customer-desc";
export type Flag = "injury" | "vulnerable" | "notDrivable" | "represented" | "uncertain" | "highPriority" | "fromCustomers";

export interface Filters {
  search: string;
  status: StatusFilter;
  liability: Liability | "any";
  value: ValueFilter;
  flags: Flag[];
  sort: SortOrder;
}

export const DEFAULT_FILTERS: Filters = { search: "", status: "open", liability: "any", value: "any", flags: [], sort: "priority" };

export const FLAG_LABEL: Record<Flag, string> = {
  injury: "Injury",
  vulnerable: "Vulnerable",
  notDrivable: "Not drivable",
  represented: "Represented",
  uncertain: "Uncertain",
  highPriority: "High priority",
  fromCustomers: "Claimant app",
};

const FLAG_TEST: Record<Flag, (c: HandlerClaim) => boolean> = {
  injury: (c) => c.injury_present || c.tp_injury_indicated,
  vulnerable: (c) => c.vulnerable_customer,
  notDrivable: (c) => !c.vehicle_drivable,
  represented: (c) => c.tp_represented,
  uncertain: (c) => c.uncertain && !c.decision,
  highPriority: (c) => c.priority_band === "High",
  fromCustomers: (c) => c.source === "customer_portal",
};

function matchesValue(claim: HandlerClaim, filter: ValueFilter): boolean {
  if (filter === "any") return true;
  const value = claim.estimated_repair_cost_gbp === null ? null : Number(claim.estimated_repair_cost_gbp);
  if (filter === "unknown") return value === null;
  if (value === null) return false;
  if (filter === "10k+") return value >= 10000;
  if (filter === "5k-10k") return value >= 5000 && value < 10000;
  return value < 5000;
}

export function applyFilters(claims: HandlerClaim[], f: Filters): HandlerClaim[] {
  const words = f.search.trim().toLowerCase();
  const result = claims.filter((c) => {
    if (f.status === "open" && c.status === "decided") return false;
    if (f.status === "decided" && c.status !== "decided") return false;
    if (f.liability !== "any" && currentLiability(c) !== f.liability) return false;
    if (!matchesValue(c, f.value)) return false;
    if (!f.flags.every((flag) => FLAG_TEST[flag](c))) return false;
    if (words) {
      const text = [c.claim_id, c.circumstances_text, c.vehicle, c.tp_insurer, c.location, c.customer_name, c.customer_id]
        .join(" ")
        .toLowerCase();
      if (!text.includes(words)) return false;
    }
    return true;
  });

  // The server already sends claims in priority order.
  if (f.sort === "newest") result.sort((a, b) => b.enol_timestamp.localeCompare(a.enol_timestamp));
  if (f.sort === "value") result.sort((a, b) => Number(b.estimated_repair_cost_gbp ?? -1) - Number(a.estimated_repair_cost_gbp ?? -1));
  // Customer IDs compare by their number, so CUST-999 comes before CUST-1000.
  const byCustomer = (a: HandlerClaim, b: HandlerClaim) => a.customer_id.localeCompare(b.customer_id, "en", { numeric: true });
  if (f.sort === "customer-asc") result.sort(byCustomer);
  if (f.sort === "customer-desc") result.sort((a, b) => byCustomer(b, a));
  return result;
}
