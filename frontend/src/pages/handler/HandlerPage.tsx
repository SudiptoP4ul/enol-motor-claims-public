import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "../../components/AppShell";
import { apiFetch, type HandlerClaim, type ReviewRequest } from "../../lib/api";
import { useBackToClose } from "../../lib/backStack";
import { ClaimList } from "./ClaimList";
import { ClaimTiles } from "./ClaimTiles";
import { Toolbar, type View } from "./Toolbar";
import { applyFilters, DEFAULT_FILTERS, type Filters } from "./filters";
import { Jarvis } from "./Jarvis";
import { ReviewSheet } from "./ReviewSheet";
import { useLiveClaims } from "./useLiveClaims";
import { Overview } from "./Overview";
import "./Handler.css";

const OVERVIEW_KEY = "enol.handlerOverview";
const LAST_VISIT_KEY = "enol.handlerLastVisit";

/** The Liability Handler workspace: claims (tiles or list) in focus, the overview at the side. */
export function HandlerPage() {
  const queryClient = useQueryClient();
  const claims = useQuery({
    queryKey: ["handler-claims"],
    queryFn: () => apiFetch<HandlerClaim[]>("/api/handler/claims"),
  });
  const { connected, lastNewClaim, lastWithdrawn } = useLiveClaims();

  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [view, setView] = useState<View>("tiles");
  const [tileIndex, setTileIndex] = useState(0);
  const [openClaimId, setOpenClaimId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // Claims that arrived since this handler's previous visit get a "New" tag.
  const [lastVisit] = useState(() => localStorage.getItem(LAST_VISIT_KEY));
  useEffect(() => {
    localStorage.setItem(LAST_VISIT_KEY, new Date().toISOString());
  }, []);
  const isNew = (claim: HandlerClaim) => lastVisit !== null && claim.enol_timestamp > lastVisit && claim.status !== "decided";
  // The overview can be folded away; the choice is remembered on this device.
  const [overviewOpen, setOverviewOpen] = useState(() => localStorage.getItem(OVERVIEW_KEY) !== "folded");
  const toggleOverview = () => {
    localStorage.setItem(OVERVIEW_KEY, overviewOpen ? "folded" : "open");
    setOverviewOpen(!overviewOpen);
  };

  const all = claims.data ?? [];
  const shown = useMemo(() => applyFilters(all, filters), [all, filters]);
  const openClaim = all.find((c) => c.claim_id === openClaimId) ?? null;
  useBackToClose(Boolean(openClaim), () => setOpenClaimId(null));

  // New filters start again from the first (highest priority) claim.
  useEffect(() => {
    setTileIndex(0);
  }, [filters]);
  useEffect(() => {
    if (tileIndex >= shown.length) setTileIndex(Math.max(0, shown.length - 1));
  }, [shown.length, tileIndex]);

  // On every visit, ask the server to refresh suggestions that need it (new claims, rule-based
  // ones, or ones made by an older model). Updates arrive through the live connection.
  const askedForAssessment = useRef(false);
  useEffect(() => {
    if (askedForAssessment.current) return;
    askedForAssessment.current = true;
    apiFetch("/api/handler/assess-pending", { method: "POST" }).catch(() => undefined);
  }, []);

  // Briefly announce claims that arrive, or are withdrawn by the claimant, while the page is open.
  const showToast = (message: string) => setToast(message);
  useEffect(() => {
    if (lastNewClaim) showToast(`New claim ${lastNewClaim.claim_id}`);
  }, [lastNewClaim]);
  useEffect(() => {
    if (!lastWithdrawn) return;
    showToast(`Claim ${lastWithdrawn.claim_id} was withdrawn by the claimant`);
    setOpenClaimId((open) => (open === lastWithdrawn.claim_id ? null : open));
  }, [lastWithdrawn]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const saveReview = async (claimId: string, review: ReviewRequest) => {
    const updated = await apiFetch<HandlerClaim>(`/api/handler/claims/${encodeURIComponent(claimId)}/review`, {
      method: "POST",
      body: review,
    });
    queryClient.setQueryData<HandlerClaim[]>(["handler-claims"], (old) =>
      old?.map((c) => (c.claim_id === updated.claim_id ? updated : c)),
    );
  };

  const liveStatus = (
    <span className={`live-dot${connected ? " is-live" : ""}`} role="status"
      aria-label={connected ? "Live updates on" : "Reconnecting"} title={connected ? "Live" : "Reconnecting…"} />
  );

  return (
    <AppShell headerExtra={liveStatus}>
      {claims.isLoading && <div className="spinner" role="status" aria-label="Loading claims" />}
      {claims.error && <p className="notice">{claims.error.message}</p>}

      {claims.data && (
        <div className={`workspace${overviewOpen ? "" : " overview-folded"}`}>
          <div className="workspace-main">
            <Toolbar filters={filters} onChange={setFilters} view={view} onViewChange={setView} />
            <section className="claims-area">
              {view === "tiles" ? (
                <ClaimTiles claims={shown} index={tileIndex} onIndexChange={setTileIndex} onOpen={(c) => setOpenClaimId(c.claim_id)} isNew={isNew} />
              ) : (
                <ClaimList claims={shown} onOpen={(c) => setOpenClaimId(c.claim_id)} isNew={isNew} />
              )}
            </section>
          </div>
          <aside className="workspace-side" aria-label="Workload overview">
            <button type="button" className="fold-button glass" onClick={toggleOverview} aria-expanded={overviewOpen}
              aria-controls="overview-panel" aria-label={overviewOpen ? "Fold the overview" : "Show the overview"}
              title={overviewOpen ? "Fold" : "Overview"}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 5l7 7-7 7" />
              </svg>
            </button>
            {overviewOpen && (
              <div className="side-scroll" id="overview-panel">
                <Overview claims={all} />
              </div>
            )}
          </aside>
        </div>
      )}

      {openClaim && <ReviewSheet key={openClaim.claim_id} claim={openClaim} onClose={() => setOpenClaimId(null)} onSave={saveReview} />}
      {toast && <div className="toast glass" role="status">{toast}</div>}
      <Jarvis onOpenClaim={setOpenClaimId} />
    </AppShell>
  );
}
