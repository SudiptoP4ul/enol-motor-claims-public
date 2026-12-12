-- Attachments, and a simpler schema.
--
-- 1. claim_files: photos and documents attached to a claim, stored in the
--    database, with what the AI read from each one.
-- 2. claim_assessments: the AI's short summary of the attachments, and whether
--    they support the customer's account.
-- 3. Remove columns that nothing uses (all of them can be rebuilt from
--    data/enol_claims.json if ever needed):
--      claims.raw_payload, claims.ingestion_event_id, claims.injury_reported_by,
--      claims.updated_at (and its trigger), claims.attachments (now claim_files),
--      policies.brand (always "Aviva"),
--      claim_assessments.ai_source (ai_model is empty for rule-based suggestions),
--      claim_assessments.reviewed_by (reviewed_by_email and audit_events keep who).
create table public.claim_files (
    id            bigint generated always as identity primary key,
    claim_id      text not null references public.claims (claim_id) on delete cascade,
    file_name     text not null,
    kind          text not null check (kind in ('image', 'document')),
    content_type  text,                 -- null for files listed in ENOL data but not received
    size_bytes    integer not null default 0,
    data          bytea,                -- the file itself (null when not received)
    ai_text       text,                 -- what the AI read: a photo description or the document text
    uploaded_at   timestamptz not null default now()
);
create index claim_files_claim_idx on public.claim_files (claim_id);

-- Only the backend reads and writes files; nobody gets direct access through the API.
alter table public.claim_files enable row level security;
revoke all on public.claim_files from anon, authenticated;

-- The sample ENOL data lists attachments (e.g. a "Damage evidence" photo) but has no files.
-- Keep them as placeholders so the evidence count and priority stay the same.
insert into public.claim_files (claim_id, file_name, kind, ai_text)
select c.claim_id,
       coalesce(nullif(a ->> 'description', ''), 'Attachment'),
       case when a ->> 'type' = 'photo' then 'image' else 'document' end,
       null
from public.claims c
cross join lateral jsonb_array_elements(c.attachments) as a;

alter table public.claim_assessments
    add column ai_attachment_summary text,
    add column ai_evidence text check (ai_evidence in ('supports', 'conflicts', 'unclear'));

drop trigger if exists claims_touch on public.claims;
drop function if exists public.touch_updated_at();

alter table public.claims
    drop column raw_payload,
    drop column ingestion_event_id,
    drop column injury_reported_by,
    drop column updated_at,
    drop column attachments;

alter table public.policies drop column brand;

alter table public.claim_assessments
    drop column ai_source,
    drop column reviewed_by;
