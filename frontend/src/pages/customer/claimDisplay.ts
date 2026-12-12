import type { ClaimStatus, ClaimSummary } from "../../lib/api";

/** How each claim status is described to the customer. */
export const STATUS_LABEL: Record<ClaimStatus, string> = {
  new: "Claim submitted",
  in_review: "Claim in progress",
  decided: "Decision made",
};

export interface TodoItem {
  title: string;
  description: string;
  done: boolean;
}

/**
 * The claim's progress list. Each step maps to a part of the ENOL record,
 * ending with the liability decision made by the Liability team.
 */
export function todoItemsFor(claim: ClaimSummary): TodoItem[] {
  return [
    { title: "What happened", description: "Description of the accident", done: true },
    {
      title: "Who was involved",
      description: claim.tp_present ? "Other party's details provided" : "No other vehicle involved",
      done: true,
    },
    {
      title: "Injuries",
      description: claim.injury_present ? "Injury details provided" : "No injuries reported",
      done: true,
    },
    {
      title: "Damage to your vehicle",
      description: claim.damage_areas.length ? "Damage details provided" : "Tell us what was damaged",
      done: claim.damage_areas.length > 0,
    },
    {
      title: "Liability decision",
      description:
        claim.status === "decided" ? "Our Liability team has made a decision" : "Our Liability team will review who was at fault",
      done: claim.status === "decided",
    },
  ];
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const formatDate = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : "—");
