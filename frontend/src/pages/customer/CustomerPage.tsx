import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Car3D } from "../../components/Car3D";
import { apiFetch, vehicleName, type ClaimSummary, type CustomerProfile, type Policy } from "../../lib/api";
import { useBackToClose } from "../../lib/backStack";
import { Avatar } from "../../components/Avatar";
import { ClaimForm } from "./ClaimForm";
import { ClaimReport } from "./ClaimReport";
import { CustomerHeader } from "./CustomerHeader";
import { EditProfileForm, SetupForm, VehicleForm } from "./ProfileForm";
import { formatDate, STATUS_LABEL, todoItemsFor } from "./claimDisplay";
import "./Customer.css";

/** Which pop-up sheet is open, if any. */
type Sheet =
  | { kind: "claim" }
  | { kind: "report"; claimId: string; withdraw?: boolean }
  | { kind: "profile" }
  | { kind: "add-vehicle" }
  | { kind: "edit-vehicle"; policy: string }
  | { kind: "remove-vehicle"; policy: string };

/**
 * Customer homepage.
 * First visit: set-up (name and first vehicle).
 * After that: their vehicles (one policy each), the selected car in 3D,
 * its claim progress, and the history of all their claims.
 */
export function CustomerPage() {
  const me = useQuery({ queryKey: ["my-profile"], queryFn: () => apiFetch<CustomerProfile>("/api/my-profile") });
  const claims = useQuery({
    queryKey: ["my-claims"],
    queryFn: () => apiFetch<ClaimSummary[]>("/api/my-claims"),
    enabled: Boolean(me.data?.setup_complete),
  });
  const [selected, setSelected] = useState<string | null>(null); // policy number
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [justSubmitted, setJustSubmitted] = useState<{ claimId: string; policy: string } | null>(null);
  const [withdrawn, setWithdrawn] = useState<string | null>(null);
  const [removedVehicle, setRemovedVehicle] = useState<string | null>(null);

  const customer = me.data;
  const ready = Boolean(customer?.setup_complete);
  const vehicles = ready ? customer!.policies : [];
  // Fall back to the first vehicle (also after one is added or the page reloads).
  const policy = vehicles.find((p) => p.policy_number === selected) ?? vehicles[0] ?? null;
  // Everything claim-related on the page is for the selected vehicle only.
  const vehicleClaims = (claims.data ?? []).filter((c) => c.policy_number === policy?.policy_number);
  const latest = vehicleClaims[0] ?? null; // newest first
  const closeSheet = () => setSheet(null);
  useBackToClose(Boolean(sheet), closeSheet);
  // Once a claim is reported, its vehicle's details (and the customer's name on it) can't be changed.
  const hasAnyClaim = (claims.data ?? []).length > 0;
  const vehicleLocked = vehicleClaims.length > 0;
  // A vehicle can be removed if it has no claims and isn't the customer's only one.
  const canRemove = !vehicleLocked && vehicles.length > 1;

  return (
    <div className="cust-page">
      <CustomerHeader customer={customer}
        onEditProfile={ready && !hasAnyClaim ? () => setSheet({ kind: "profile" }) : undefined} />

      <main className="cust-main">
        {me.isLoading && <div className="spinner" role="status" aria-label="Loading" />}
        {me.error && <p className="notice">{me.error.message}</p>}

        {/* First visit: set-up */}
        {customer && !ready && (
          <section className="setup-card glass">
            <SetupForm />
          </section>
        )}

        {/* Dashboard */}
        {customer && policy && (
          <>
            {removedVehicle && (
              <p className="notice info" role="status">
                {removedVehicle} has been removed from your account.
              </p>
            )}
            {withdrawn && (
              <p className="notice info" role="status">
                Claim <strong>{withdrawn}</strong> has been withdrawn and deleted.
              </p>
            )}
            {justSubmitted?.policy === policy.policy_number && justSubmitted.claimId !== withdrawn && (
              <p className="notice info" role="status">
                Thanks, claim <strong>{justSubmitted.claimId}</strong> has been sent to our Liability team.
              </p>
            )}

            {/* Vehicle switcher */}
            <nav className="vehicle-switcher" aria-label="Your vehicles">
              {vehicles.map((v) => (
                <button
                  key={v.policy_number}
                  type="button"
                  className="vehicle-chip"
                  aria-pressed={v.policy_number === policy.policy_number}
                  onClick={() => setSelected(v.policy_number)}
                >
                  {vehicleName(v)}
                </button>
              ))}
              <button type="button" className="vehicle-chip vehicle-chip-add" onClick={() => setSheet({ kind: "add-vehicle" })}>
                + Add vehicle
              </button>
            </nav>

            <section className="policy-head">
              <div className="policy-icon" aria-hidden="true">
                <CarGlyph />
              </div>
              <div className="policy-info">
                <h1>Motor insurance</h1>
                <dl className="policy-meta">
                  <div>
                    <dt>Policy number</dt>
                    <dd>{policy.policy_number}</dd>
                  </div>
                  <div>
                    <dt>Cover</dt>
                    <dd>{policy.cover_type}</dd>
                  </div>
                  <div>
                    <dt>Claimant ID</dt>
                    <dd>{customer.customer_id}</dd>
                  </div>
                </dl>
              </div>
            </section>

            <div className="cust-grid">
              {/* Vehicle card */}
              <article className="vehicle-card glass">
                <div className="car-wrap">
                  <Car3D make={policy.vehicle_make} model={policy.vehicle_model} year={policy.vehicle_year} />
                </div>

                <h2 className="vehicle-name">
                  {policy.vehicle_make}
                  <span>{policy.vehicle_model}</span>
                </h2>

                <div className="vehicle-tags">
                  {policy.vehicle_year && <span className="year-tag">{policy.vehicle_year}</span>}
                  {policy.vehicle_commercial_use && <span className="year-tag">Business use</span>}
                  {latest && (
                    <span className={`status-pill status-${latest.status}`}>
                      <StatusIcon />
                      {STATUS_LABEL[latest.status]}
                    </span>
                  )}
                </div>

                <div className="holder">
                  <Avatar name={customer.full_name} url={customer.avatar_url} size={40} />
                  <div>
                    <small className="muted">Main policy holder</small>
                    <p>{customer.full_name}</p>
                  </div>
                  {vehicleLocked ? (
                    <small className="muted locked-note" title="Vehicle details can't be changed once a claim is reported">
                      Locked: claim reported
                    </small>
                  ) : (
                    <div className="vehicle-actions">
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => setSheet({ kind: "edit-vehicle", policy: policy.policy_number })}
                      >
                        Edit vehicle
                      </button>
                      {canRemove && (
                        <button
                          type="button"
                          className="btn btn-small btn-danger-outline"
                          onClick={() => setSheet({ kind: "remove-vehicle", policy: policy.policy_number })}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <button type="button" className="btn btn-primary report-button" onClick={() => setSheet({ kind: "claim" })}>
                  Report a claim
                </button>
              </article>

              {/* To do list for the selected vehicle's latest claim */}
              <article className="todo-card glass">
                <h2>To do list:</h2>
                {latest ? (
                  <ul className="todo-list">
                    {todoItemsFor(latest).map((item) => (
                      <li key={item.title}>
                        <span className={`todo-check${item.done ? " done" : ""}`} aria-label={item.done ? "Done" : "To do"}>
                          {item.done && (
                            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                              <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
                            </svg>
                          )}
                        </span>
                        <div>
                          <strong>{item.title}</strong>
                          <small className="muted">{item.description}</small>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="todo-empty">
                    <p className="muted">
                      No open claims for this vehicle. If you have had an accident, tell us what happened.
                    </p>
                    <button type="button" className="btn btn-primary" onClick={() => setSheet({ kind: "claim" })}>
                      Report a claim
                    </button>
                  </div>
                )}
              </article>
            </div>

            {/* Claim history for the selected vehicle (hidden when it has none) */}
            {vehicleClaims.length > 0 && (
              <section className="history glass">
                <h2>Claims for this vehicle</h2>
                <ul>
                  {vehicleClaims.map((claim) => (
                    <li key={claim.claim_id}>
                      <div>
                        <strong>{claim.claim_id}</strong>
                        <small className="muted">
                          {formatDate(claim.enol_timestamp)} · {claim.vehicle}
                          {claim.attachments > 0 && ` · ${claim.attachments} attachment${claim.attachments === 1 ? "" : "s"}`}
                        </small>
                      </div>
                      <div className="history-actions">
                        <span className={`status-pill status-${claim.status}`}>{STATUS_LABEL[claim.status]}</span>
                        <button type="button" className="btn btn-small" onClick={() => setSheet({ kind: "report", claimId: claim.claim_id })}>
                          View report
                        </button>
                        {claim.status !== "decided" && (
                          <button type="button" className="btn btn-small btn-danger-outline"
                            onClick={() => setSheet({ kind: "report", claimId: claim.claim_id, withdraw: true })}>
                            Withdraw
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {claims.error && <p className="notice">{claims.error.message}</p>}
          </>
        )}
      </main>

      {/* Pop-up sheets */}
      {sheet?.kind === "claim" && policy && (
        <ClaimForm
          vehicles={vehicles}
          initialPolicy={policy.policy_number}
          onClose={closeSheet}
          onSubmitted={(claim) => {
            closeSheet();
            setSelected(claim.policy_number); // show the vehicle the claim was for
            setJustSubmitted({ claimId: claim.claim_id, policy: claim.policy_number });
            setWithdrawn(null);
          }}
        />
      )}
      {sheet?.kind === "report" && (
        <ClaimReport
          claimId={sheet.claimId}
          startWithdrawing={sheet.withdraw}
          onClose={closeSheet}
          onWithdrawn={(claimId) => {
            closeSheet();
            setWithdrawn(claimId);
          }}
        />
      )}
      {sheet?.kind === "remove-vehicle" && (
        <SheetFrame onClose={closeSheet} narrow>
          <RemoveVehicle
            vehicle={vehicles.find((v) => v.policy_number === sheet.policy)!}
            onClose={closeSheet}
            onRemoved={(name) => {
              closeSheet();
              setSelected(null); // show the first remaining vehicle
              setRemovedVehicle(name);
              setJustSubmitted(null);
            }}
          />
        </SheetFrame>
      )}
      {sheet && sheet.kind !== "claim" && sheet.kind !== "report" && sheet.kind !== "remove-vehicle" && customer && (
        <SheetFrame onClose={closeSheet}>
          {sheet.kind === "profile" && <EditProfileForm saved={customer} onClose={closeSheet} />}
          {sheet.kind === "add-vehicle" && (
            <VehicleForm
              saved={customer}
              onClose={closeSheet}
              // Show the vehicle just added (policy numbers count up, so it is the last one).
              onSaved={(profile) => setSelected(profile.policies.at(-1)?.policy_number ?? null)}
            />
          )}
          {sheet.kind === "edit-vehicle" && <VehicleForm saved={customer} editing={sheet.policy} onClose={closeSheet} />}
        </SheetFrame>
      )}
    </div>
  );
}

/** Confirm, then remove a vehicle (and its policy) that has no claims. */
function RemoveVehicle({ vehicle, onClose, onRemoved }: { vehicle: Policy; onClose: () => void; onRemoved: (name: string) => void }) {
  const queryClient = useQueryClient();
  const name = vehicleName(vehicle);
  const remove = useMutation({
    mutationFn: () => apiFetch<CustomerProfile>(`/api/my-vehicles/${encodeURIComponent(vehicle.policy_number)}`, { method: "DELETE" }),
    onSuccess: (profile) => {
      queryClient.setQueryData(["my-profile"], profile);
      onRemoved(name);
    },
  });
  return (
    <div className="remove-vehicle">
      <h2>Remove {name}?</h2>
      <p className="muted">
        Its policy <strong>{vehicle.policy_number}</strong> ({vehicle.cover_type}) will be removed from your account.
        This can't be undone, but you can add the vehicle again later.
      </p>
      {remove.error && <p className="notice">{remove.error.message}</p>}
      <div className="remove-vehicle-actions">
        <button type="button" className="btn" onClick={onClose}>Keep vehicle</button>
        <button type="button" className="btn btn-danger" onClick={() => remove.mutate()} disabled={remove.isPending}>
          {remove.isPending ? "Removing…" : "Remove vehicle"}
        </button>
      </div>
    </div>
  );
}

function SheetFrame({ onClose, narrow = false, children }: { onClose: () => void; narrow?: boolean; children: ReactNode }) {
  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet glass${narrow ? " sheet-narrow" : ""}`} role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  );
}

function StatusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 1.5l7 12.5H1z" fill="currentColor" />
      <path d="M8 6v4M8 11.6v.4" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Outline car (side view), in the style of modern system icons. */
function CarGlyph() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round">
      {/* body and roof */}
      <path d="M4.6 16.5H3.8a1.3 1.3 0 0 1-1.3-1.3v-2.1c0-.7.5-1.3 1.2-1.4l2.6-.5 2.3-3a2 2 0 0 1 1.6-.8h4.6c.6 0 1.1.3 1.5.7l2.6 3.1 1.9.4c.7.2 1.2.8 1.2 1.5v2.1c0 .7-.6 1.3-1.3 1.3h-.6" />
      <path d="M8.6 16.5h6.8" />
      {/* window line */}
      <path d="M6.6 11.2h12" />
      <path d="M12.2 7.5v3.7" />
      {/* wheels */}
      <circle cx="6.6" cy="16.6" r="1.9" />
      <circle cx="17.4" cy="16.6" r="1.9" />
    </svg>
  );
}
