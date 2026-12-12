import { COVER_TYPES, type CoverType, type Policy, type VehicleDetails } from "../../lib/api";
import { Field, Section, Switch } from "./formParts";

/** What the vehicle inputs hold while being typed (numbers arrive as text). */
export interface VehicleInput {
  cover_type: CoverType | "";
  vehicle_make: string;
  vehicle_model: string;
  vehicle_year: string;
  vehicle_commercial_use: boolean;
}

export const EMPTY_VEHICLE: VehicleInput = {
  cover_type: "",
  vehicle_make: "",
  vehicle_model: "",
  vehicle_year: "",
  vehicle_commercial_use: false,
};

export function vehicleInputFrom(policy: Policy): VehicleInput {
  return {
    cover_type: policy.cover_type as CoverType,
    vehicle_make: policy.vehicle_make ?? "",
    vehicle_model: policy.vehicle_model ?? "",
    vehicle_year: policy.vehicle_year ? String(policy.vehicle_year) : "",
    vehicle_commercial_use: policy.vehicle_commercial_use,
  };
}

export function toVehicleDetails(input: VehicleInput): VehicleDetails {
  return { ...input, cover_type: input.cover_type as CoverType, vehicle_year: Number(input.vehicle_year) };
}

/** Cover type + vehicle inputs, shared by set-up and the add/edit vehicle form. */
export function VehicleFields({ value, onChange }: { value: VehicleInput; onChange: (next: VehicleInput) => void }) {
  const thisYear = new Date().getFullYear();
  const set = <K extends keyof VehicleInput>(key: K, v: VehicleInput[K]) => onChange({ ...value, [key]: v });

  return (
    <>
      <Section title="Motor policy">
        <Field label="Type of cover" wide>
          <select required value={value.cover_type} onChange={(e) => set("cover_type", e.target.value as CoverType)}>
            <option value="" disabled>
              Choose your cover
            </option>
            {COVER_TYPES.map((cover) => (
              <option key={cover} value={cover}>
                {cover}
              </option>
            ))}
          </select>
        </Field>
      </Section>

      <Section title="Insured vehicle">
        <Field label="Make">
          <input required maxLength={50} placeholder="e.g. Nissan" value={value.vehicle_make}
            onChange={(e) => set("vehicle_make", e.target.value)} />
        </Field>
        <Field label="Model">
          <input required maxLength={50} placeholder="e.g. Qashqai" value={value.vehicle_model}
            onChange={(e) => set("vehicle_model", e.target.value)} />
        </Field>
        <Field label="Year">
          <input type="number" required min={1950} max={thisYear + 1} placeholder={`e.g. ${thisYear - 3}`}
            value={value.vehicle_year} onChange={(e) => set("vehicle_year", e.target.value)} />
        </Field>
        <Switch label="Used for business" checked={value.vehicle_commercial_use}
          onChange={(v) => set("vehicle_commercial_use", v)} />
      </Section>
    </>
  );
}
