import { LIABILITY_LABEL, type Liability } from "../../lib/api";

/** A small coloured pill: always text plus colour, so colour is never the only cue. */
export function LiabilityBadge({ liability, suffix }: { liability: Liability; suffix?: string }) {
  return (
    <span className={`liability-badge liability-${liability}`}>
      <span className="liability-dot" aria-hidden="true" />
      {LIABILITY_LABEL[liability]}
      {suffix && <span className="liability-suffix">{suffix}</span>}
    </span>
  );
}
