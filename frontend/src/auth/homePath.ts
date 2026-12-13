import type { UserRole } from "../lib/api";

/** Where each role lands after signing in. */
export function homePathFor(role: UserRole): string {
  return role === "handler" ? "/handler" : "/claimant";
}
