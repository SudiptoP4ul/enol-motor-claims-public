import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { apiFetch, LIABILITY_LABEL, type HandlerClaim, type Liability, type ReviewRequest } from "../../lib/api";
import { AttachmentStrip, AttachmentSummary, StageBadge } from "./Attachments";
import { ClaimAvatar } from "./ClaimAvatar";
import { RefreshIcon } from "./RefreshIcon";
import { timeAgo, useFreshSuggestion } from "./useFreshSuggestion";
import { LiabilityBadge } from "./LiabilityBadge";
import { customerLabel, formatDate, formatMoney, formatTime } from "./format";

interface Props {
  claim: HandlerClaim;
  onClose: () => void;
  onSave: (claimId: string, review: ReviewRequest) => Promise<void>;
}

const LIABILITIES: Liability[] = ["fault", "nonfault", "split"];

/** Full claim details, the suggestion, and the handler's decision form. */
export function ReviewSheet({ claim, onClose, onSave }: Props) {
  const causeCodes = useQuery({
    queryKey: ["cause-codes"],
    queryFn: () => apiFetch<string[]>("/api/handler/cause-codes"),
    staleTime: Infinity,
  });
  const start = claim.decision ?? claim.recommendation;
  const [liability, setLiability] = useState<Liability | null>(start?.liability ?? null);
  const [causeCode, setCauseCode] = useState(start?.cause_code ?? "");
  const [note, setNote] = useState(claim.decision?.note ?? "");
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false); // a decided claim can be edited at any time
  const decided = claim.status === "decided";
  const showForm = !decided || editing;

  // Every time a claim is opened, the AI reviews it again with the latest facts and attachments.
  const fresh = useFreshSuggestion();
  const [touched, setTouched] = useState(false); // the handler has started choosing
  useEffect(() => {
    fresh.mutate(claim.claim_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claim.claim_id]);
  // Until the handler makes a choice, the form follows the latest suggestion.
  useEffect(() => {
    const rec = claim.recommendation;
    if (!touched && !claim.decision && rec) {
      setLiability(rec.liability);
      setCauseCode(rec.cause_code);
    }
  }, [claim.recommendation, claim.decision, touched]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async (submit: boolean) => {
    if (!liability || !causeCode) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(claim.claim_id, { liability, cause_code: causeCode, note: note.trim() || null, submit });
      if (submit) onClose();
      else setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
      setConfirmSubmit(false);
    }
  };

  const rec = claim.recommendation;
  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet glass review-sheet" role="dialog" aria-modal="true" aria-labelledby="review-title">
        <header className="sheet-header">
          <div className="review-title">
            <ClaimAvatar claim={claim} size={44} />
            <div>
              <h2 id="review-title">{customerLabel(claim)}</h2>
              <small className="muted review-subtitle">
                {claim.claim_id} · {claim.policy_number} <StageBadge claim={claim} />
              </small>
            </div>
          </div>
          <button type="button" className="btn sheet-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <div className="sheet-body review-body">
          <p className="focus-description">“{claim.circumstances_text}”</p>

          <div className="detail-grid">
            <Detail title="Incident">
              <Row label="Reported">{formatDate(claim.enol_timestamp)} {formatTime(claim.enol_timestamp)}</Row>
              {claim.loss_datetime && <Row label="Happened">{formatDate(claim.loss_datetime)} {formatTime(claim.loss_datetime)}</Row>}
              <Row label="Location">{claim.location ?? "—"}</Row>
              <Row label="Police">{claim.police_reported ? "Reported" : "Not reported"}</Row>
              <Row label="Source">{claim.source === "customer_portal" ? "Claimant app" : "Online ENOL"}</Row>
            </Detail>
            <Detail title="Vehicle and policy">
              <Row label="Vehicle">{claim.vehicle}</Row>
              <Row label="Drivable">{claim.vehicle_drivable ? "Yes" : "No"}</Row>
              <Row label="Business use">{claim.vehicle_commercial_use ? "Yes" : "No"}</Row>
              <Row label="Cover">{claim.cover_type}</Row>
              <Row label="Vulnerable">{claim.vulnerable_customer ? "Yes" : "No"}</Row>
            </Detail>
            <Detail title="Third party">
              <Row label="Involved">{claim.tp_present ? `Yes (${claim.tp_number_of_vehicles} vehicle${claim.tp_number_of_vehicles === 1 ? "" : "s"})` : "No"}</Row>
              <Row label="Insurer">{claim.tp_insurer ?? "—"}</Row>
              <Row label="Solicitor">{claim.tp_represented ? "Yes" : "No"}</Row>
              <Row label="Injured">{claim.tp_injury_indicated ? "Indicated" : "No"}</Row>
            </Detail>
            <Detail title="Injury and damage">
              <Row label="Our claimant">{claim.injury_present ? claim.injury_details || "Injured" : "No injury"}</Row>
              {claim.injury_present && <Row label="Medical help">{claim.injury_medical_attention ? "Yes" : "No"}</Row>}
              <Row label="Damage">{claim.damage_areas.join(", ") || "—"}</Row>
              <Row label="Estimate">{formatMoney(claim.estimated_repair_cost_gbp)}</Row>
            </Detail>
          </div>

          <Detail title={`Attachments (${claim.attachments.length})`}>
            {claim.attachments.length ? (
              <>
                <AttachmentStrip attachments={claim.attachments} large />
                <AttachmentSummary claim={claim} />
              </>
            ) : (
              <p className="muted">No photos or documents.</p>
            )}
          </Detail>

          <Detail title={`Priority: ${claim.priority_band} · ${claim.priority_score}`}>
            <ul className="reason-list">
              {claim.priority_reasons.length ? claim.priority_reasons.map((r) => <li key={r}>{r}</li>) : <li>No risk factors</li>}
            </ul>
          </Detail>

          <section className="recommendation">
            <div className="recommendation-head">
              <small className="muted">
                {fresh.isPending ? (
                  <span className="reviewing"><span className="pulse-dot" aria-hidden="true" />AI is reviewing…</span>
                ) : (
                  <>Suggestion ({rec?.source === "llm" ? "AI" : "rules"}, not final){rec?.assessed_at && ` · updated ${timeAgo(rec.assessed_at)}`}</>
                )}
              </small>
              <span className="recommendation-tools">
                {claim.uncertain && <span className="uncertain-tag">Uncertain: please check</span>}
                <button type="button" className="refresh-button" onClick={() => fresh.mutate(claim.claim_id)}
                  disabled={fresh.isPending} aria-label="Ask the AI again" title="Ask the AI again">
                  <RefreshIcon spinning={fresh.isPending} />
                </button>
              </span>
            </div>
            {rec ? (
              <>
                <p>
                  <LiabilityBadge liability={rec.liability} suffix={`${Math.round(rec.confidence * 100)}%`} /> {rec.cause_code}
                </p>
                {rec.rationale && <p className="muted rationale">{rec.rationale}</p>}
                {fresh.data && !fresh.data.refreshed && (
                  <p className="muted rationale">The AI is busy right now, so this is the last suggestion. Try ↻ again in a moment.</p>
                )}
                {rec.liability !== claim.rules_liability && (
                  <p className="muted rationale">Note: the rule check suggests {LIABILITY_LABEL[claim.rules_liability]}.</p>
                )}
              </>
            ) : (
              <p className="muted">Assessing…</p>
            )}
          </section>

          {!showForm && claim.decision ? (
            <section className="decision-done">
              <small className="muted">Final decision</small>
              <p>
                <LiabilityBadge liability={claim.decision.liability} /> {claim.decision.cause_code}
              </p>
              {claim.decision.note && <p className="muted">“{claim.decision.note}”</p>}
              <small className="muted">
                by {claim.decision.reviewed_by_email}
                {claim.decision.reviewed_at && ` on ${formatDate(claim.decision.reviewed_at)} ${formatTime(claim.decision.reviewed_at)}`}
              </small>
              <button type="button" className="btn btn-small edit-decision" onClick={() => setEditing(true)}>
                Edit decision
              </button>
            </section>
          ) : (
            <section className="decision-form">
              <h3>{decided ? "Edit the decision" : "Your decision"}</h3>
              <div className="liability-picker" role="radiogroup" aria-label="Liability">
                {LIABILITIES.map((l) => (
                  <button key={l} type="button" role="radio" aria-checked={liability === l}
                    className={`liability-option liability-${l}`} onClick={() => { setTouched(true); setLiability(l); }}>
                    {LIABILITY_LABEL[l]}
                  </button>
                ))}
              </div>
              <label className="field">
                <span>Cause code</span>
                <select value={causeCode} onChange={(e) => { setTouched(true); setCauseCode(e.target.value); }}>
                  <option value="" disabled>
                    Choose a cause code
                  </option>
                  {(causeCodes.data ?? []).map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Note (optional)</span>
                <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Third party admitted fault on the phone" />
              </label>
              {error && <p className="notice">{error}</p>}
            </section>
          )}
        </div>

        {showForm && (
          <footer className="sheet-footer">
            {confirmSubmit ? (
              <>
                <span className="confirm-text">
                  Submit <strong>{liability && LIABILITY_LABEL[liability]}</strong> · {causeCode} as final? You can still edit it later.
                </span>
                <button type="button" className="btn" onClick={() => setConfirmSubmit(false)}>
                  Cancel
                </button>
                <button type="button" className="btn btn-primary" onClick={() => save(true)} disabled={saving}>
                  {saving ? "Submitting…" : "Submit"}
                </button>
              </>
            ) : (
              <>
                {editing && (
                  <button type="button" className="btn" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                )}
                <button type="button" className="btn" onClick={() => save(false)} disabled={saving || !liability || !causeCode}
                  title={decided ? "Reopens the claim as a draft (in review)" : undefined}>
                  {saving ? "Saving…" : decided ? "Reopen as draft" : "Save update"}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setConfirmSubmit(true)} disabled={!liability || !causeCode}>
                  {decided ? "Save final decision" : "Submit final decision"}
                </button>
              </>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}

function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="detail">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="detail-row">
      <span className="muted">{label}</span>
      <span>{children}</span>
    </p>
  );
}
