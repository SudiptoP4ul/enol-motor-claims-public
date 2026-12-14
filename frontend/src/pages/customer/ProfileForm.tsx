import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type SubmitEvent, type ReactNode } from "react";
import { apiFetch, type CustomerDetails, type CustomerProfile, type ProfileUpdate, type VehicleDetails } from "../../lib/api";
import { Field, Section } from "./formParts";
import { EMPTY_VEHICLE, toVehicleDetails, VehicleFields, vehicleInputFrom, type VehicleInput } from "./VehicleFields";

/** Saves through the API, then stores the returned profile so the page updates at once. */
function useProfileSave<T>(path: string, method: "POST" | "PUT", onDone: (profile: CustomerProfile) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: T) => apiFetch<CustomerProfile>(path, { method, body }),
    onSuccess: (profile) => {
      queryClient.setQueryData(["my-profile"], profile);
      onDone(profile);
    },
  });
}

function FormShell(props: {
  title: string;
  intro?: string;
  error: Error | null;
  saving: boolean;
  submitLabel: string;
  onSubmit: () => void;
  onCancel?: () => void;
  children: ReactNode;
}) {
  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    props.onSubmit();
  };
  return (
    <form className="profile-form" onSubmit={handleSubmit} aria-label={props.title}>
      <header className="profile-form-header">
        <h2>{props.title}</h2>
        {props.intro && <p className="muted">{props.intro}</p>}
      </header>
      {props.children}
      <footer className="profile-form-footer">
        {props.error && <p className="notice">{props.error.message}</p>}
        {props.onCancel && (
          <button type="button" className="btn" onClick={props.onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={props.saving}>
          {props.saving ? "Saving…" : props.submitLabel}
        </button>
      </footer>
    </form>
  );
}

/** First visit: the customer's name and their first vehicle. Always starts empty. */
export function SetupForm() {
  const [fullName, setFullName] = useState("");
  const [vehicle, setVehicle] = useState<VehicleInput>(EMPTY_VEHICLE);
  const save = useProfileSave<CustomerDetails>("/api/my-profile/setup", "POST", () => undefined);

  return (
    <FormShell
      title="Tell us about you and your car"
      intro="We need these details once. You can add more vehicles afterwards."
      error={save.error}
      saving={save.isPending}
      submitLabel="Save and continue"
      onSubmit={() => save.mutate({ full_name: fullName, ...toVehicleDetails(vehicle) })}
    >
      <Section title="About you">
        <Field label="Full name" wide>
          <input required minLength={2} maxLength={100} autoComplete="name" placeholder="e.g. Georgia Williams"
            value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </Field>
      </Section>
      <VehicleFields value={vehicle} onChange={setVehicle} />
    </FormShell>
  );
}

/** "Edit profile" from the account menu: the customer's own details. */
export function EditProfileForm({ saved, onClose }: { saved: CustomerProfile; onClose: () => void }) {
  const [fullName, setFullName] = useState(saved.full_name ?? "");
  const save = useProfileSave<ProfileUpdate>("/api/my-profile", "PUT", onClose);

  return (
    <FormShell
      title="Edit your profile"
      error={save.error}
      saving={save.isPending}
      submitLabel="Save changes"
      onSubmit={() => save.mutate({ full_name: fullName })}
      onCancel={onClose}
    >
      <Section title="About you">
        <Field label="Full name" wide>
          <input required minLength={2} maxLength={100} autoComplete="name"
            value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </Field>
      </Section>
    </FormShell>
  );
}

/**
 * Add another vehicle (a new policy), or edit one the customer already has.
 * Adding starts empty; editing starts from the saved vehicle.
 */
export function VehicleForm({ saved, editing, onClose, onSaved }: {
  saved: CustomerProfile;
  editing?: string; // policy number of the vehicle being edited
  onClose: () => void;
  onSaved?: (profile: CustomerProfile) => void;
}) {
  const existing = saved.policies.find((p) => p.policy_number === editing);
  const [vehicle, setVehicle] = useState<VehicleInput>(existing ? vehicleInputFrom(existing) : EMPTY_VEHICLE);
  const save = useProfileSave<VehicleDetails>(
    existing ? `/api/my-vehicles/${encodeURIComponent(existing.policy_number)}` : "/api/my-vehicles",
    existing ? "PUT" : "POST",
    (profile) => {
      onSaved?.(profile);
      onClose();
    },
  );

  return (
    <FormShell
      title={existing ? `Edit vehicle · ${existing.policy_number}` : "Add a vehicle"}
      intro={existing ? undefined : "Each vehicle has its own motor policy."}
      error={save.error}
      saving={save.isPending}
      submitLabel={existing ? "Save changes" : "Add vehicle"}
      onSubmit={() => save.mutate(toVehicleDetails(vehicle))}
      onCancel={onClose}
    >
      <VehicleFields value={vehicle} onChange={setVehicle} />
    </FormShell>
  );
}
