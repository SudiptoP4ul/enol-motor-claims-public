import type { HandlerClaim } from "../../lib/api";
import { StageBadge } from "./Attachments";
import { ClaimAvatar } from "./ClaimAvatar";
import { LiabilityBadge } from "./LiabilityBadge";
import { claimFlags, customerLabel, formatDate, formatMoney, formatTime } from "./format";

interface Props {
  claims: HandlerClaim[];
  onOpen: (claim: HandlerClaim) => void;
  isNew: (claim: HandlerClaim) => boolean;
}

/** Compact table of claims; click a row to review it. */
export function ClaimList({ claims, onOpen, isNew }: Props) {
  if (!claims.length) return <p className="muted empty-state">No claims match these filters.</p>;

  return (
    <div className="claim-table-wrap">
      <table className="claim-table">
        <thead>
          <tr>
            <th>Customer</th>
            <th>Received</th>
            <th>Liability</th>
            <th>Status</th>
            <th className="num">Repair</th>
            <th>Priority</th>
            <th>Flags</th>
          </tr>
        </thead>
        <tbody>
          {claims.map((c) => {
            const shown = c.decision ?? c.recommendation;
            const files = c.attachments.filter((a) => a.available).length;
            return (
              <tr key={c.claim_id} onClick={() => onOpen(c)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(c)}>
                <td>
                  <div className="cell-customer">
                    <ClaimAvatar claim={c} size={36} />
                    <div className="cell-text">
                      <strong>
                        {customerLabel(c)}
                        {isNew(c) && <span className="new-tag">New</span>}
                      </strong>
                      <small className="muted">{c.claim_id} · {c.vehicle}</small>
                    </div>
                  </div>
                </td>
                <td className="nowrap">
                  {formatDate(c.enol_timestamp)} <small className="muted">{formatTime(c.enol_timestamp)}</small>
                </td>
                <td>
                  {shown ? (
                    <div className="cell-text">
                      <span>
                        <LiabilityBadge liability={shown.liability} />
                        {c.uncertain && !c.decision && <span className="uncertain-tag">Check</span>}
                      </span>
                      <small className="muted">{shown.cause_code}</small>
                    </div>
                  ) : (
                    <small className="muted">Assessing…</small>
                  )}
                </td>
                <td>
                  <StageBadge claim={c} />
                </td>
                <td className="num">{formatMoney(c.estimated_repair_cost_gbp)}</td>
                <td className="nowrap">
                  <span className={`priority priority-${c.priority_band.toLowerCase()}`}>
                    {c.priority_band} {c.priority_score}
                  </span>
                </td>
                <td>
                  <ul className="flag-list">
                    {claimFlags(c).map((f) => <li key={f}>{f}</li>)}
                    {files > 0 && <li title="Photos or documents attached">{files} file{files === 1 ? "" : "s"}</li>}
                  </ul>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
