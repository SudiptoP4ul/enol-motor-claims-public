-- Simplify: drop columns that are either derived from other data or never read
-- by the app (when each record was created is already in audit_events).

-- A claim belongs to a customer through its policy, so this copy is redundant
-- (and two copies could disagree). The original ENOL record keeps it in raw_payload.
alter table public.claims drop column customer_id;

-- Creation times: never read; audit_events records ingestion, set-up and new vehicles.
-- (claims.updated_at stays: handlers will change claim status.)
alter table public.claims    drop column created_at;
alter table public.customers drop column created_at;
alter table public.policies  drop column created_at;

-- Role changes are recorded in audit_events, so this is not needed either.
drop trigger profiles_touch on public.profiles;
alter table public.profiles drop column updated_at;


-- Every vehicle in the application, in one place (read-only).
-- Each policy covers exactly one vehicle, as in the ENOL data.
-- security_invoker = the caller's own permissions and RLS apply, so the browser
-- still cannot read it; use it from the Supabase dashboard or the backend.
create view public.vehicles with (security_invoker = true) as
select
    po.policy_number,
    po.customer_id,
    c.full_name                as customer_name,
    pr.email                   as account_email,      -- null for sample customers (no account)
    po.cover_type,
    po.vehicle_year,
    po.vehicle_make,
    po.vehicle_model,
    po.vehicle_commercial_use,
    count(cl.claim_id)         as claims,
    max(cl.enol_timestamp)     as latest_claim_at
from public.policies po
join public.customers c        on c.customer_id = po.customer_id
left join public.profiles pr   on pr.customer_id = po.customer_id
left join public.claims cl     on cl.policy_number = po.policy_number
where po.vehicle_make is not null
group by po.policy_number, c.full_name, pr.email;

comment on view public.vehicles is 'All insured vehicles (one per policy) with owner, cover and claim count. Read-only.';

revoke all on public.vehicles from anon, authenticated;
