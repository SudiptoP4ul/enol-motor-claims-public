import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ChangeEvent, type SubmitEvent } from "react";
import { apiFetch, vehicleName, type ClaimCreate, type ClaimSummary, type Policy } from "../../lib/api";
import { Field, Section, Switch } from "./formParts";

const DAMAGE_AREAS = ["Front bumper", "Rear bumper", "Bonnet", "Boot lid", "Doors", "Nearside wing",
  "Offside wing", "Windscreen", "Radiator", "Roof"];
const MAX_FILES = 5;
const MAX_FILE_MB = 8;
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.docx,.txt";
const ALLOWED = /\.(jpe?g|png|webp|pdf|docx|txt)$/i;
const INSURERS = ["Admiral", "Ageas", "Allianz", "AXA", "Direct Line", "Esure", "Hastings", "LV=", "RSA", "Zurich"];

/** "2026-12-10T09:30" in the user's local time, for the date-time picker. */
function localDateTimeNow(): string {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
}

function blankForm(policyNumber: string): ClaimCreate {
  return {
    policy_number: policyNumber,
    loss_datetime: localDateTimeNow(),
    location: "",
    circumstances_text: "",
    police_reported: false,
    vehicle_drivable: true,
    tp_present: false,
    tp_insurer: null,
    tp_represented: false,
    tp_number_of_vehicles: 1,
    tp_injury_indicated: false,
    injury_present: false,
    injury_details: null,
    injury_medical_attention: false,
    damage_areas: [],
    estimated_repair_cost_gbp: null,
  };
}

interface Props {
  vehicles: Policy[]; // the customer's insured vehicles (one policy each)
  initialPolicy: string; // the vehicle selected on the page
  onClose: () => void;
  onSubmitted: (claim: ClaimSummary) => void;
}

/** The "Report a claim" sheet. Its sections match the customer's to-do list. */
export function ClaimForm({ vehicles, initialPolicy, onClose, onSubmitted }: Props) {
  const [form, setForm] = useState<ClaimCreate>(() => blankForm(initialPolicy));
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const insured = vehicles.find((v) => v.policy_number === form.policy_number) ?? vehicles[0];
  const queryClient = useQueryClient();

  const set = <K extends keyof ClaimCreate>(key: K, value: ClaimCreate[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = useMutation({
    // The form and its files go in one upload, so a claim is never saved without its attachments.
    mutationFn: (data: ClaimCreate) => {
      const body = new FormData();
      body.append("claim", JSON.stringify({
        ...data,
        loss_datetime: new Date(data.loss_datetime).toISOString(),
        damage_areas: data.damage_areas.map((area) => area.toLowerCase()),
      }));
      files.forEach((file) => body.append("files", file, file.name));
      return apiFetch<ClaimSummary>("/api/my-claims", { method: "POST", body });
    },
    onSuccess: (claim) => {
      queryClient.invalidateQueries({ queryKey: ["my-claims"] });
      onSubmitted(claim);
    },
  });

  // Close with the Escape key, like any macOS sheet.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit.mutate(form);
  };

  const addFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = ""; // lets the same file be picked again after removing it
    const problem =
      picked.find((f) => !ALLOWED.test(f.name)) ? "Only photos (JPG, PNG, WEBP) and documents (PDF, Word, text) can be attached."
      : picked.find((f) => f.size > MAX_FILE_MB * 1024 * 1024) ? `Each file must be ${MAX_FILE_MB} MB or smaller.`
      : files.length + picked.length > MAX_FILES ? `You can attach up to ${MAX_FILES} files.`
      : null;
    setFileError(problem);
    if (!problem) setFiles((current) => [...current, ...picked]);
  };

  const toggleArea = (area: string) =>
    set(
      "damage_areas",
      form.damage_areas.includes(area) ? form.damage_areas.filter((a) => a !== area) : [...form.damage_areas, area],
    );

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="sheet glass" onSubmit={handleSubmit} aria-labelledby="claim-form-title">
        <header className="sheet-header">
          <h2 id="claim-form-title">Report a claim</h2>
          <button type="button" className="btn sheet-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <div className="sheet-body">
          <Section title="What happened">
            <Field label="Date and time of the accident">
              <input
                type="datetime-local"
                required
                max={localDateTimeNow()}
                value={form.loss_datetime}
                onChange={(e) => set("loss_datetime", e.target.value)}
              />
            </Field>
            <Field label="Where did it happen?">
              <input required minLength={2} maxLength={200} placeholder="e.g. A47, Norwich"
                value={form.location} onChange={(e) => set("location", e.target.value)} />
            </Field>
            <Field label="Tell us what happened" wide>
              <textarea required minLength={10} maxLength={2000} rows={3}
                placeholder="e.g. I was stationary in traffic when a car struck my rear bumper."
                value={form.circumstances_text} onChange={(e) => set("circumstances_text", e.target.value)} />
            </Field>
            <Switch label="The police attended" checked={form.police_reported} onChange={(v) => set("police_reported", v)} />
          </Section>

          <Section title="Your vehicle">
            {vehicles.length > 1 ? (
              <Field label="Which vehicle was involved?" wide>
                <select required value={form.policy_number} onChange={(e) => set("policy_number", e.target.value)}>
                  {vehicles.map((v) => (
                    <option key={v.policy_number} value={v.policy_number}>
                      {vehicleName(v)} · {v.policy_number}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <p className="insured-vehicle wide">
                <span className="muted">Insured vehicle · {insured.policy_number}</span>
                <strong>{vehicleName(insured)}</strong>
              </p>
            )}
            <Switch label="The car can still be driven" checked={form.vehicle_drivable} onChange={(v) => set("vehicle_drivable", v)} />
          </Section>

          <Section title="Who was involved">
            <Switch label="Another vehicle was involved" checked={form.tp_present} onChange={(v) => set("tp_present", v)} />
            {form.tp_present && (
              <>
                <Field label="Their insurer (if known)">
                  <input list="insurers" maxLength={60} value={form.tp_insurer ?? ""}
                    onChange={(e) => set("tp_insurer", e.target.value || null)} />
                  <datalist id="insurers">
                    {INSURERS.map((name) => <option key={name} value={name} />)}
                  </datalist>
                </Field>
                <Field label="Number of other vehicles">
                  <input type="number" min={1} max={10} value={form.tp_number_of_vehicles}
                    onChange={(e) => set("tp_number_of_vehicles", Number(e.target.value))} />
                </Field>
                <Switch label="They have a solicitor" checked={form.tp_represented} onChange={(v) => set("tp_represented", v)} />
                <Switch label="Someone in the other vehicle was hurt" checked={form.tp_injury_indicated}
                  onChange={(v) => set("tp_injury_indicated", v)} />
              </>
            )}
          </Section>

          <Section title="Injuries">
            <Switch label="You or a passenger were hurt" checked={form.injury_present} onChange={(v) => set("injury_present", v)} />
            {form.injury_present && (
              <>
                <Field label="What injuries?" wide>
                  <input maxLength={500} placeholder="e.g. Neck pain" value={form.injury_details ?? ""}
                    onChange={(e) => set("injury_details", e.target.value || null)} />
                </Field>
                <Switch label="Medical help was needed" checked={form.injury_medical_attention}
                  onChange={(v) => set("injury_medical_attention", v)} />
              </>
            )}
          </Section>

          <Section title="Damage to your vehicle">
            <div className="chips wide" role="group" aria-label="Damaged areas">
              {DAMAGE_AREAS.map((area) => (
                <button key={area} type="button" className="chip" aria-pressed={form.damage_areas.includes(area)}
                  onClick={() => toggleArea(area)}>
                  {area}
                </button>
              ))}
            </div>
            <Field label="Repair estimate in £ (if you have one)">
              <input type="number" min={0} max={1000000} step="0.01" value={form.estimated_repair_cost_gbp ?? ""}
                onChange={(e) => set("estimated_repair_cost_gbp", e.target.value === "" ? null : Number(e.target.value))} />
            </Field>
          </Section>

          <Section title="Photos and documents">
            <div className="attach wide">
              <ul className="attach-list">
                {files.map((file, i) => (
                  <li key={`${file.name}-${i}`} className="attach-item">
                    <FilePreview file={file} />
                    <span className="attach-name" title={file.name}>{file.name}</span>
                    <button type="button" className="attach-remove" aria-label={`Remove ${file.name}`}
                      onClick={() => setFiles((current) => current.filter((_, j) => j !== i))}>✕</button>
                  </li>
                ))}
                {files.length < MAX_FILES && (
                  <li>
                    <label className="attach-add">
                      <input type="file" accept={ACCEPT} multiple onChange={addFiles} />
                      <span aria-hidden="true">＋</span>
                      Add photos or documents
                    </label>
                  </li>
                )}
              </ul>
              <small className="muted">
                Photos of the damage and the scene, police or witness statements, repair quotes. Up to {MAX_FILES} files,{" "}
                {MAX_FILE_MB} MB each.
              </small>
              {fileError && <p className="notice">{fileError}</p>}
            </div>
          </Section>
        </div>

        <footer className="sheet-footer">
          {submit.error && <p className="notice">{submit.error.message}</p>}
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submit.isPending}>
            {submit.isPending ? "Sending…" : "Submit claim"}
          </button>
        </footer>
      </form>
    </div>
  );
}

/** A small preview: the photo itself, or a document icon. */
function FilePreview({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  const isImage = file.type.startsWith("image/");
  useEffect(() => {
    if (!isImage) return;
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file, isImage]);

  if (isImage && url) return <img className="attach-thumb" src={url} alt="" />;
  return (
    <span className="attach-thumb attach-doc" aria-hidden="true">
      {file.name.split(".").pop()?.toUpperCase().slice(0, 4)}
    </span>
  );
}
