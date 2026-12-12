import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { apiFetch, apiFileUrl, type ClaimReport } from "../../lib/api";
import { STATUS_LABEL } from "./claimDisplay";

const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—");

interface Props {
  claimId: string;
  startWithdrawing?: boolean; // opened from the "Withdraw" button: ask straight away
  onClose: () => void;
  onWithdrawn: (claimId: string) => void;
}

/** The customer's submitted report, read-only, with the option to withdraw an undecided claim. */
export function ClaimReport({ claimId, startWithdrawing = false, onClose, onWithdrawn }: Props) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(startWithdrawing);
  const report = useQuery({
    queryKey: ["my-claim", claimId],
    queryFn: () => apiFetch<ClaimReport>(`/api/my-claims/${encodeURIComponent(claimId)}`),
  });
  const withdraw = useMutation({
    mutationFn: () => apiFetch<void>(`/api/my-claims/${encodeURIComponent(claimId)}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-claims"] });
      queryClient.removeQueries({ queryKey: ["my-claim", claimId] });
      onWithdrawn(claimId);
    },
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const r = report.data;
  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet glass" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <header className="sheet-header">
          <div>
            <h2 id="report-title">Claim {claimId}</h2>
            {r && <span className={`status-pill status-${r.status}`}>{STATUS_LABEL[r.status]}</span>}
          </div>
          <button type="button" className="btn sheet-close" onClick={onClose} aria-label="Close">✕</button>
        </header>

        <div className="sheet-body report-body">
          {report.isLoading && <div className="spinner" role="status" aria-label="Loading" />}
          {report.error && <p className="notice">{report.error.message}</p>}
          {r && (
            <>
              <ReportSection title="What happened">
                <Item label="Reported">{dateTime(r.enol_timestamp)}</Item>
                <Item label="Accident">{dateTime(r.loss_datetime)}</Item>
                <Item label="Where">{r.location ?? "—"}</Item>
                <Item label="Police attended">{r.police_reported ? "Yes" : "No"}</Item>
                <p className="report-text">{r.circumstances_text}</p>
              </ReportSection>
              <ReportSection title="Your vehicle">
                <Item label="Vehicle">{r.vehicle}</Item>
                <Item label="Policy">{r.policy_number}</Item>
                <Item label="Can still be driven">{r.vehicle_drivable ? "Yes" : "No"}</Item>
              </ReportSection>
              <ReportSection title="Who was involved">
                {r.tp_present ? (
                  <>
                    <Item label="Other vehicles">{r.tp_number_of_vehicles}</Item>
                    <Item label="Their insurer">{r.tp_insurer ?? "Not known"}</Item>
                    <Item label="They have a solicitor">{r.tp_represented ? "Yes" : "No"}</Item>
                    <Item label="Someone in the other vehicle was hurt">{r.tp_injury_indicated ? "Yes" : "No"}</Item>
                  </>
                ) : (
                  <Item label="Another vehicle">No</Item>
                )}
              </ReportSection>
              <ReportSection title="Injuries">
                <Item label="You or a passenger were hurt">{r.injury_present ? "Yes" : "No"}</Item>
                {r.injury_present && <Item label="Injuries">{r.injury_details || "—"}</Item>}
                {r.injury_present && <Item label="Medical help needed">{r.injury_medical_attention ? "Yes" : "No"}</Item>}
              </ReportSection>
              <ReportSection title="Damage">
                <Item label="Damaged areas">{r.damage_areas.length ? r.damage_areas.join(", ") : "—"}</Item>
                <Item label="Repair estimate">
                  {r.estimated_repair_cost_gbp === null ? "Not given" : money.format(Number(r.estimated_repair_cost_gbp))}
                </Item>
              </ReportSection>
              <ReportSection title={`Photos and documents (${r.attachments.length})`}>
                {r.attachments.length ? (
                  <ul className="attach-list">
                    {r.attachments.map((file) => <ReportFile key={file.id} claimId={claimId} file={file} />)}
                  </ul>
                ) : (
                  <p className="muted">None attached.</p>
                )}
              </ReportSection>
              <p className="muted report-note">Submitted reports can't be changed. If something is wrong, withdraw the claim and report it again.</p>
            </>
          )}
        </div>

        <footer className="sheet-footer">
          {withdraw.error && <p className="notice">{withdraw.error.message}</p>}
          {r && r.status !== "decided" && (confirming ? (
            <>
              <span className="confirm-text">
                Withdraw this claim? It will be <strong>permanently deleted</strong>, with its photos and documents. This can't be undone.
              </span>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>Keep claim</button>
              <button type="button" className="btn btn-danger" onClick={() => withdraw.mutate()} disabled={withdraw.isPending}>
                {withdraw.isPending ? "Withdrawing…" : "Withdraw claim"}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-danger-outline" onClick={() => setConfirming(true)}>Withdraw claim</button>
          ))}
          {r?.status === "decided" && <span className="muted confirm-text">This claim has been decided, so it can't be withdrawn.</span>}
          {!confirming && <button type="button" className="btn" onClick={onClose}>Close</button>}
        </footer>
      </div>
    </div>
  );
}

function ReportSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="report-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="report-item">
      <span className="muted">{label}</span>
      <span>{children}</span>
    </p>
  );
}

/** One of the customer's own files: a thumbnail for photos; opens in a new tab. */
function ReportFile({ claimId, file }: { claimId: string; file: ClaimReport["attachments"][number] }) {
  const path = `/api/my-claims/${encodeURIComponent(claimId)}/files/${file.id}`;
  const url = useQuery({ queryKey: ["my-claim-file", file.id], queryFn: () => apiFileUrl(path), staleTime: Infinity });
  const open = () => url.data && window.open(url.data, "_blank", "noopener");
  return (
    <li className="attach-item">
      <button type="button" className="report-file" onClick={open} title={`Open ${file.file_name}`}>
        {file.kind === "image" && url.data ? (
          <img className="attach-thumb" src={url.data} alt={file.file_name} />
        ) : (
          <span className="attach-thumb attach-doc" aria-hidden="true">{file.file_name.split(".").pop()?.toUpperCase().slice(0, 4)}</span>
        )}
      </button>
      <span className="attach-name" title={file.file_name}>{file.file_name}</span>
    </li>
  );
}
