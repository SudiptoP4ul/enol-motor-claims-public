import { useState } from "react";
import { currentLiability, LIABILITY_LABEL, type HandlerClaim } from "../../lib/api";

/**
 * The customer's photo (or initials, or a default person icon), with a ring showing
 * the liability: red = fault, green = non-fault, yellow = split, grey = not assessed.
 */
export function ClaimAvatar({ claim, size = 48 }: { claim: HandlerClaim; size?: number }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const liability = currentLiability(claim);
  const initials = (claim.customer_name ?? "")
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const label = liability ? LIABILITY_LABEL[liability] : "Not assessed";
  return (
    <span
      className={`claim-avatar ring-${liability ?? "none"}`}
      style={{ width: size, height: size }}
      title={label}
      aria-label={`${claim.customer_name ?? "Customer"}: ${label}`}
    >
      {claim.avatar_url && !photoFailed ? (
        <img src={claim.avatar_url} alt="" referrerPolicy="no-referrer" onError={() => setPhotoFailed(true)} />
      ) : initials ? (
        <span className="claim-avatar-initials" style={{ fontSize: size * 0.36 }}>{initials}</span>
      ) : (
        <svg viewBox="0 0 24 24" width={size * 0.5} height={size * 0.5} fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z" />
        </svg>
      )}
    </span>
  );
}
