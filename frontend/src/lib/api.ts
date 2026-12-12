import { supabase } from "./supabase";

/** The backend's address. On Render it arrives as a short service name (e.g. "enol-api-lia5"),
 *  so the public address is completed from it. */
export const API_BASE_URL = fullAddress((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000");

function fullAddress(value: string): string {
  if (value.startsWith("http")) return value;
  return `https://${value.includes(".") ? value : `${value}.onrender.com`}`;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function authHeader(): Promise<Record<string, string>> {
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Calls the backend with the user's sign-in token attached. A FormData body is sent as an upload. */
export async function apiFetch<T>(path: string, options: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown } = {}): Promise<T> {
  const upload = options.body instanceof FormData;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(upload ? {} : { "Content-Type": "application/json" }),
      ...(await authHeader()),
    },
    body: options.body === undefined ? undefined : upload ? (options.body as FormData) : JSON.stringify(options.body),
  });

  if (!response.ok) {
    const detail = await response
      .json()
      .then((json) => {
        if (typeof json.detail === "string") return json.detail;
        // Validation errors arrive as a list: show the first one in plain words.
        const first = Array.isArray(json.detail) ? json.detail[0] : null;
        return first?.msg ? String(first.msg).replace(/^Value error, /, "") : null;
      })
      .catch(() => null);
    throw new ApiError(response.status, detail ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T; // e.g. a withdrawn claim: nothing to return
  return (await response.json()) as T;
}

/** Downloads a protected file (e.g. a claim attachment) as a local object URL. */
export async function apiFileUrl(path: string): Promise<string> {
  const response = await fetch(`${API_BASE_URL}${path}`, { headers: await authHeader() });
  if (!response.ok) throw new ApiError(response.status, `Could not load the file (${response.status})`);
  return URL.createObjectURL(await response.blob());
}

/** Posts JSON and returns the answer as a file (e.g. spoken audio). */
export async function apiPostForBlob(path: string, body: unknown): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new ApiError(response.status, `Request failed (${response.status})`);
  return response.blob();
}

// Shapes returned by the API (mirror backend/app/schemas.py)
export type UserRole = "customer" | "handler";

export interface Profile {
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: UserRole | null;
  account_id: string | null; // CUST-1050 for customers, H-0001 for handlers
  created_at: string | null;
}

export type ClaimStatus = "new" | "in_review" | "decided";

export interface ClaimSummary {
  claim_id: string;
  policy_number: string;
  status: ClaimStatus;
  enol_timestamp: string;
  location: string | null;
  circumstances_text: string;
  vehicle: string;
  vehicle_make: string | null;
  vehicle_model: string | null;
  vehicle_year: number | null;
  tp_insurer: string | null;
  injury_present: boolean;
  vehicle_drivable: boolean;
  police_reported: boolean;
  tp_present: boolean;
  damage_areas: string[];
  estimated_repair_cost_gbp: string | null;
  attachments: number;
}

/** The cover types that appear in the ENOL data. */
export const COVER_TYPES = ["Comprehensive", "Third Party, Fire & Theft"] as const;
export type CoverType = (typeof COVER_TYPES)[number];

export interface Policy {
  policy_number: string;
  cover_type: string;
  vehicle_make: string | null;
  vehicle_model: string | null;
  vehicle_year: number | null;
  vehicle_commercial_use: boolean;
}

/** GET /api/my-profile – everything the customer portal shows about the customer. */
export interface CustomerProfile {
  full_name: string | null;
  email: string;
  avatar_url: string | null;
  customer_id: string | null;
  member_since: string | null;
  setup_complete: boolean; // name and first insured vehicle saved
  policies: Policy[]; // one policy per insured vehicle, as in the ENOL data
}

/** One insured vehicle and its cover (POST /api/my-vehicles, PUT /api/my-vehicles/{policy}). */
export interface VehicleDetails {
  cover_type: CoverType;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_year: number;
  vehicle_commercial_use: boolean;
}

/** POST /api/my-profile/setup – first visit: name plus the first vehicle. */
export interface CustomerDetails extends VehicleDetails {
  full_name: string;
}

/** PUT /api/my-profile – "Edit profile". */
export interface ProfileUpdate {
  full_name: string;
}

/** "2022 Nissan Qashqai" */
export function vehicleName(policy: Policy): string {
  return [policy.vehicle_year, policy.vehicle_make, policy.vehicle_model].filter(Boolean).join(" ");
}

/** What the "Report a claim" form sends (mirrors ClaimCreate in backend/app/schemas.py). */
export interface ClaimCreate {
  policy_number: string; // which of the customer's vehicles
  loss_datetime: string;
  location: string;
  circumstances_text: string;
  police_reported: boolean;
  vehicle_drivable: boolean;
  tp_present: boolean;
  tp_insurer: string | null;
  tp_represented: boolean;
  tp_number_of_vehicles: number;
  tp_injury_indicated: boolean;
  injury_present: boolean;
  injury_details: string | null;
  injury_medical_attention: boolean;
  damage_areas: string[];
  estimated_repair_cost_gbp: number | null;
}

/** GET /api/vehicle-3d – a Sketchfab 3D model for a car, with its credit (or null). */
export interface Vehicle3D {
  uid: string;
  name: string;
  author: string;
  author_url: string | null;
  license: string | null;
  viewer_url: string | null;
  embed_url: string | null;
}

// Liability handlers
export type Liability = "fault" | "nonfault" | "split";

export const LIABILITY_LABEL: Record<Liability, string> = {
  fault: "Fault",
  nonfault: "Non-fault",
  split: "Split",
};

export interface Recommendation {
  liability: Liability;
  cause_code: string;
  confidence: number;
  rationale: string | null;
  source: "llm" | "rules";
  assessed_at: string | null;
}

/** A photo or document on a claim. The file itself is fetched with apiFileUrl(`/api/handler/files/${id}`). */
export interface Attachment {
  id: number;
  file_name: string;
  kind: "image" | "document";
  content_type: string | null;
  size_bytes: number;
  available: boolean; // false: listed in the ENOL data, but no file was received
  read: boolean;
  ai_note: string | null;
}

export interface Decision {
  liability: Liability;
  cause_code: string;
  note: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string | null;
}

/** GET /api/handler/claims – one claim as a handler sees it. */
export interface HandlerClaim {
  claim_id: string;
  status: ClaimStatus;
  enol_timestamp: string;
  loss_datetime: string | null;
  location: string | null;
  area: string; // town, city or motorway
  circumstances_text: string;
  source: string;
  policy_number: string;
  cover_type: string;
  customer_id: string;
  customer_name: string | null;
  avatar_url: string | null;
  vulnerable_customer: boolean;
  vehicle: string;
  vehicle_drivable: boolean;
  vehicle_commercial_use: boolean;
  police_reported: boolean;
  tp_present: boolean;
  tp_insurer: string | null;
  tp_represented: boolean;
  tp_number_of_vehicles: number;
  tp_injury_indicated: boolean;
  injury_present: boolean;
  injury_details: string | null;
  injury_medical_attention: boolean;
  damage_areas: string[];
  estimated_repair_cost_gbp: string | null;
  attachments: Attachment[];
  ai_status: "reading" | "assessing" | "ready";
  priority_score: number;
  priority_band: "High" | "Medium" | "Low";
  priority_reasons: string[];
  recommendation: Recommendation | null;
  rules_liability: Liability;
  uncertain: boolean;
  decision: Decision | null;
}

/** POST /api/handler/claims/{id}/review */
export interface ReviewRequest {
  liability: Liability;
  cause_code: string;
  note: string | null;
  submit: boolean; // false = save as draft, true = final decision
}

export interface JarvisAnswer {
  answer: string;
  spoken: string | null; // a short version for reading aloud
  claim_ids: string[];
  interpreted_as: string | null;
}

/** The decision if made, otherwise the recommendation. */
export function currentLiability(claim: HandlerClaim): Liability | null {
  return claim.decision?.liability ?? claim.recommendation?.liability ?? null;
}

/** POST /api/handler/jarvis/voice */
export interface VoiceAnswer {
  transcript: string;
  answer: JarvisAnswer;
}

/** GET /api/my-claims/{id} – everything the customer submitted for one claim. */
export interface ClaimReport {
  claim_id: string;
  policy_number: string;
  status: ClaimStatus;
  enol_timestamp: string;
  loss_datetime: string | null;
  location: string | null;
  circumstances_text: string;
  police_reported: boolean;
  vehicle: string;
  vehicle_drivable: boolean;
  tp_present: boolean;
  tp_insurer: string | null;
  tp_represented: boolean;
  tp_number_of_vehicles: number;
  tp_injury_indicated: boolean;
  injury_present: boolean;
  injury_details: string | null;
  injury_medical_attention: boolean;
  damage_areas: string[];
  estimated_repair_cost_gbp: string | null;
  attachments: { id: number; file_name: string; kind: "image" | "document"; size_bytes: number }[];
}
