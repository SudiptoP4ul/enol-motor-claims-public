import { useEffect, useRef, useState, type ReactNode } from "react";
import { LIABILITY_LABEL, type Liability } from "../../lib/api";
import { useKeepOnScreen } from "../../lib/keepOnScreen";
import { DEFAULT_FILTERS, FLAG_LABEL, type Filters, type Flag, type SortOrder, type StatusFilter, type ValueFilter } from "./filters";

export type View = "tiles" | "list";

interface Props {
  filters: Filters;
  onChange: (next: Filters) => void;
  view: View;
  onViewChange: (view: View) => void;
}

const FLAGS = Object.keys(FLAG_LABEL) as Flag[];
const SORTS: { value: SortOrder; label: string }[] = [
  { value: "priority", label: "Priority" },
  { value: "value", label: "Repair value" },
  { value: "newest", label: "Newest first" },
  { value: "customer-asc", label: "Claimant ID, ascending" },
  { value: "customer-desc", label: "Claimant ID, descending" },
];
const STATUSES: { value: StatusFilter; label: string }[] = [
  { value: "open", label: "To review" },
  { value: "decided", label: "Decided" },
  { value: "all", label: "All" },
];
const VALUES: { value: ValueFilter; label: string }[] = [
  { value: "any", label: "Any" },
  { value: "10k+", label: "£10k+" },
  { value: "5k-10k", label: "£5k–10k" },
  { value: "under5k", label: "Under £5k" },
  { value: "unknown", label: "Not known" },
];

/** Search, a sort menu and a filter panel (both icon buttons), and the tiles/list switch. */
export function Toolbar({ filters, onChange, view, onViewChange }: Props) {
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...filters, [key]: value });
  const toggleFlag = (flag: Flag) =>
    set("flags", filters.flags.includes(flag) ? filters.flags.filter((f) => f !== flag) : [...filters.flags, flag]);

  const activeFilters =
    Number(filters.status !== DEFAULT_FILTERS.status) +
    Number(filters.liability !== "any") +
    Number(filters.value !== "any") +
    filters.flags.length;

  return (
    <div className="toolbar">
      <label className="search-field">
        <SearchIcon />
        <input type="search" placeholder="Search" value={filters.search}
          onChange={(e) => set("search", e.target.value)} aria-label="Search claims" />
      </label>

      <Popover label="Sort" icon={<SortIcon />} tone="sort">
        {(close) => (
          <ul className="menu" role="menu">
            {SORTS.map((s) => (
              <li key={s.value}>
                <button type="button" role="menuitemradio" aria-checked={filters.sort === s.value}
                  onClick={() => { set("sort", s.value); close(); }}>
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Popover>

      <Popover label="Filter" icon={<FilterIcon />} tone="filter" badge={activeFilters}>
        {() => (
          <div className="filter-panel">
            <FilterGroup title="Status">
              {STATUSES.map((s) => (
                <button key={s.value} type="button" className="chip" aria-pressed={filters.status === s.value}
                  onClick={() => set("status", s.value)}>{s.label}</button>
              ))}
            </FilterGroup>
            <FilterGroup title="Liability">
              <button type="button" className="chip" aria-pressed={filters.liability === "any"} onClick={() => set("liability", "any")}>Any</button>
              {(["fault", "nonfault", "split"] as Liability[]).map((l) => (
                <button key={l} type="button" className="chip" aria-pressed={filters.liability === l} onClick={() => set("liability", l)}>
                  <span className={`chip-dot liability-${l}`} aria-hidden="true" />
                  {LIABILITY_LABEL[l]}
                </button>
              ))}
            </FilterGroup>
            <FilterGroup title="Repair value">
              {VALUES.map((v) => (
                <button key={v.value} type="button" className="chip" aria-pressed={filters.value === v.value}
                  onClick={() => set("value", v.value)}>{v.label}</button>
              ))}
            </FilterGroup>
            <FilterGroup title="Risk factors">
              {FLAGS.map((flag) => (
                <button key={flag} type="button" className="chip" aria-pressed={filters.flags.includes(flag)}
                  onClick={() => toggleFlag(flag)}>{FLAG_LABEL[flag]}</button>
              ))}
            </FilterGroup>
            {activeFilters > 0 && (
              <button type="button" className="link-button" onClick={() => onChange({ ...DEFAULT_FILTERS, search: filters.search, sort: filters.sort })}>
                Clear filters
              </button>
            )}
          </div>
        )}
      </Popover>

      <div className="view-toggle" role="radiogroup" aria-label="View">
        <button type="button" role="radio" aria-checked={view === "tiles"} aria-label="Tiles" title="Tiles" onClick={() => onViewChange("tiles")}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <rect x="1" y="1" width="6" height="6" rx="1.8" />
            <rect x="9" y="1" width="6" height="6" rx="1.8" />
            <rect x="1" y="9" width="6" height="6" rx="1.8" />
            <rect x="9" y="9" width="6" height="6" rx="1.8" />
          </svg>
        </button>
        <button type="button" role="radio" aria-checked={view === "list"} aria-label="List" title="List" onClick={() => onViewChange("list")}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <rect x="1" y="2" width="14" height="2.4" rx="1.2" />
            <rect x="1" y="6.8" width="14" height="2.4" rx="1.2" />
            <rect x="1" y="11.6" width="14" height="2.4" rx="1.2" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="filter-group">
      <legend>{title}</legend>
      <div className="chips">{children}</div>
    </fieldset>
  );
}

/** An icon button that opens a small panel; closes on outside click or Escape. */
function Popover({ label, icon, tone, badge = 0, children }: {
  label: string;
  icon: ReactNode;
  tone: "sort" | "filter";
  badge?: number;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useKeepOnScreen(panelRef, open);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => !ref.current?.contains(event.target as Node) && setOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="popover" ref={ref}>
      <button type="button" className={`icon-button icon-${tone}`} aria-label={label} title={label}
        aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {icon}
        {badge > 0 && <span className="icon-badge">{badge}</span>}
      </button>
      {open && <div className="popover-panel glass" ref={panelRef}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  );
}

function SortIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 4v16M3.5 16.5L7 20l3.5-3.5" />
      <path d="M17 20V4M13.5 7.5L17 4l3.5 3.5" />
    </svg>
  );
}

function FilterIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6h16M7 12h10M10 18h4" />
    </svg>
  );
}
