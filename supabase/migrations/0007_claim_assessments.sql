-- One row per claim: the AI's recommendation and the handler's decision, side by side.
-- Nothing is final until a handler submits: status 'decided' on the claim marks that.
-- (Priority is not stored: it is worked out from the claim each time, so it is never stale.)

create type public.liability as enum ('fault', 'nonfault', 'split');

create table public.claim_assessments (
    claim_id            text primary key references public.claims (claim_id) on delete cascade,

    -- Recommendation (from the AI model, or from the rules if the model is unavailable)
    ai_liability        public.liability,
    ai_cause_code       text,
    ai_confidence       numeric(3, 2) check (ai_confidence between 0 and 1),
    ai_rationale        text,
    ai_source           text check (ai_source in ('llm', 'rules')),
    ai_model            text,
    ai_assessed_at      timestamptz,

    -- Handler's review: saved as a draft ('in_review') until submitted ('decided')
    final_liability     public.liability,
    final_cause_code    text,
    final_note          text,
    reviewed_by         uuid,          -- profile id (kept even if the account is deleted)
    reviewed_by_email   text,
    reviewed_at         timestamptz
);

alter table public.claim_assessments enable row level security;
