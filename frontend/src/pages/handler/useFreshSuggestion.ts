import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type HandlerClaim } from "../../lib/api";

interface FreshSuggestion {
  claim: HandlerClaim;
  refreshed: boolean; // false: the AI was busy, the last suggestion is kept
}

/** Asks the AI for a fresh suggestion for one claim, and puts the result straight into the list. */
export function useFreshSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (claimId: string) =>
      apiFetch<FreshSuggestion>(`/api/handler/claims/${encodeURIComponent(claimId)}/suggest`, { method: "POST" }),
    onSuccess: ({ claim }) =>
      queryClient.setQueryData<HandlerClaim[]>(["handler-claims"], (old) =>
        old?.map((c) => (c.claim_id === claim.claim_id ? claim : c)),
      ),
  });
}

/** "just now", "3 min ago", "2 h ago", or a date. */
export function timeAgo(iso: string | null): string {
  if (!iso) return "";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
