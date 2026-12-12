-- Audit entries must outlive the accounts that created them.
--
-- The link from audit_events.actor_id to profiles was set to "ON DELETE SET NULL",
-- but audit_events is append-only, so that update was blocked and no user with any
-- audit history could ever be deleted. Each entry already keeps a copy of the
-- actor's id and email, so the link is not needed: drop it.
alter table public.audit_events drop constraint audit_events_actor_id_fkey;

comment on column public.audit_events.actor_id is
    'Id of the profile that acted (kept even if that account is later deleted); null = system.';
comment on column public.audit_events.actor_email is
    'Email of the actor at the time of the event, kept for the audit trail.';
