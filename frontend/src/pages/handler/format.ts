import type { HandlerClaim } from "../../lib/api";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const moneyFormat = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

export const formatDate = (iso: string) => dateFormat.format(new Date(iso));
export const formatTime = (iso: string) => timeFormat.format(new Date(iso));
export const formatMoney = (value: string | null) => (value === null ? "Not known" : moneyFormat.format(Number(value)));

/** The customer's name, or a neutral label when the sample data has it redacted. */
export const customerLabel = (claim: HandlerClaim) => claim.customer_name ?? `Claimant ${claim.customer_id}`;

export const STATUS_TEXT = { new: "To review", in_review: "In review", decided: "Decided" } as const;

/** Short labels for the risk factors a handler should notice. */
export function claimFlags(claim: HandlerClaim): string[] {
  return [
    (claim.injury_present || claim.tp_injury_indicated) && "Injury",
    claim.vulnerable_customer && "Vulnerable",
    !claim.vehicle_drivable && "Not drivable",
    claim.tp_represented && "Represented",
  ].filter((flag): flag is string => Boolean(flag));
}
