import type { KeyboardEvent } from "react";
import type { HandlerClaim } from "../../lib/api";
import { AttachmentStrip, AttachmentSummary, StageBadge } from "./Attachments";
import { ClaimAvatar } from "./ClaimAvatar";
import { LiabilityBadge } from "./LiabilityBadge";
import { RefreshIcon } from "./RefreshIcon";
import { timeAgo, useFreshSuggestion } from "./useFreshSuggestion";
import { claimFlags, customerLabel, formatDate, formatMoney, formatTime } from "./format";

interface Props {
  claims: HandlerClaim[];
  index: number;
  onIndexChange: (index: number) => void;
  onOpen: (claim: HandlerClaim) => void;
  isNew: (claim: HandlerClaim) => boolean; // arrived since the handler's last visit
}

const SIDE = 3; // customers shown either side of the selected one
const SIZES = [112, 64, 50, 40]; // avatar size by distance from the centre

/** The selected customer large in the middle, neighbours either side, arrows to move. */
export function ClaimTiles({ claims, index, onIndexChange, onOpen, isNew }: Props) {
  const fresh = useFreshSuggestion();
  const claim = claims[index];
  if (!claim) return <p className="muted empty-state">No claims match these filters.</p>;

  const count = claims.length;
  const go = (step: number) => onIndexChange((index + step + count) % count);

  // The list wraps around, so the selected customer is always in the centre.
  const left = Math.min(SIDE, Math.floor((count - 1) / 2));
  const right = Math.min(SIDE, count - 1 - left);
  const slots: (number | null)[] = [];
  for (let offset = -SIDE; offset <= SIDE; offset++) {
    const visible = offset === 0 || (offset < 0 ? -offset <= left : offset <= right);
    slots.push(visible ? offset : null);
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") go(-1);
    if (event.key === "ArrowRight") go(1);
  };

  const rec = claim.recommendation;
  const shown = claim.decision ?? rec;
  const flags = claimFlags(claim);

  return (
    <div className="tiles" onKeyDown={onKeyDown}>
      <div className="carousel">
        <button type="button" className="nav-arrow" onClick={() => go(-1)} aria-label="Previous claim" disabled={count < 2}>
          <Chevron direction="left" />
        </button>
        <div className="avatar-strip" role="listbox" aria-label="Claims">
          {slots.map((offset, slot) => {
            if (offset === null) {
              const distance = Math.abs(slot - SIDE);
              return <span key={`gap-${slot}`} className={`strip-gap distance-${distance}`} style={{ width: SIZES[distance] }} />;
            }
            const i = (index + offset + count) % count;
            const c = claims[i];
            return (
              <button
                key={c.claim_id}
                type="button"
                role="option"
                aria-selected={offset === 0}
                className={`strip-item distance-${Math.abs(offset)}`}
                onClick={() => (offset === 0 ? onOpen(c) : onIndexChange(i))}
                title={`${customerLabel(c)} · ${c.claim_id}`}
              >
                <ClaimAvatar claim={c} size={SIZES[Math.abs(offset)]} />
              </button>
            );
          })}
        </div>
        <button type="button" className="nav-arrow" onClick={() => go(1)} aria-label="Next claim" disabled={count < 2}>
          <Chevron direction="right" />
        </button>
      </div>

      <article className="focus-card" aria-live="polite">
        <header className="focus-head">
          <div className="focus-badges">
            {isNew(claim) && <span className="new-tag">New</span>}
            <StageBadge claim={claim} />
          </div>
          <h2>{customerLabel(claim)}</h2>
          <p className="muted">
            {claim.claim_id} · {claim.vehicle} · {formatDate(claim.enol_timestamp)} {formatTime(claim.enol_timestamp)}
            {claim.location && ` · ${claim.location}`}
          </p>
        </header>

        <p className="focus-description">{claim.circumstances_text}</p>

        <dl className="focus-facts">
          <div>
            <dt>Priority</dt>
            <dd className={`priority priority-${claim.priority_band.toLowerCase()}`}>
              {claim.priority_band} {claim.priority_score}
            </dd>
          </div>
          <div>
            <dt>Estimated repair</dt>
            <dd>{formatMoney(claim.estimated_repair_cost_gbp)}</dd>
          </div>
          <div>
            <dt>Third party</dt>
            <dd>{claim.tp_insurer ?? "None"}</dd>
          </div>
        </dl>

        {flags.length > 0 && (
          <ul className="flag-list">
            {flags.map((f) => <li key={f}>{f}</li>)}
          </ul>
        )}

        {claim.attachments.length > 0 && (
          <section className="focus-attachments">
            <AttachmentStrip attachments={claim.attachments} />
            <AttachmentSummary claim={claim} />
          </section>
        )}

        <section className="suggestion">
          {shown ? (
            <p className="suggestion-line">
              <LiabilityBadge liability={shown.liability}
                suffix={claim.decision ? "Final" : rec ? `${Math.round(rec.confidence * 100)}%` : undefined} />
              <span>{shown.cause_code}</span>
              {!claim.decision && claim.uncertain && <span className="uncertain-tag">Check</span>}
              <button type="button" className="refresh-button" onClick={() => fresh.mutate(claim.claim_id)}
                disabled={fresh.isPending} aria-label="Ask the AI again" title="Ask the AI again">
                <RefreshIcon spinning={fresh.isPending && fresh.variables === claim.claim_id} />
              </button>
            </p>
          ) : (
            <p className="muted">Assessing…</p>
          )}
          {!claim.decision && rec?.rationale && <p className="muted rationale">{rec.rationale}</p>}
          {rec?.assessed_at && (
            <small className="muted suggestion-age">
              {fresh.isPending && fresh.variables === claim.claim_id ? "AI is reviewing…" : `AI suggestion updated ${timeAgo(rec.assessed_at)}`}
            </small>
          )}
        </section>

        <button type="button" className="btn btn-primary review-button" onClick={() => onOpen(claim)}>
          {claim.decision ? "View decision" : "Review"}
        </button>
        <small className="muted tile-count">{index + 1} / {count}</small>
      </article>
    </div>
  );
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={direction === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
    </svg>
  );
}
