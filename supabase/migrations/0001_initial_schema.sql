-- ENOL – Motor Claims : initial schema
--
-- How the tables relate:
--
--   auth.users (managed by Supabase Auth / Google sign-in)
--        │ 1:1
--        ▼
--   profiles ──(customer accounts only)──▶ customers ──1:n──▶ policies
--                                              │                  │
--                                              └──────1:n──── claims ◀──┘
--
--   handler_allowlist : emails allowed to take the "Liability Handler" role
--   audit_events      : append-only log of everything important that happens
--
-- Security model: Row Level Security (RLS) is ON for every table.
-- The browser only talks to Supabase for sign-in; all data goes through the
-- FastAPI backend, which connects with a server-side database role.
-- Enum types (a fixed list of allowed values = fewer data-quality bugs)
create type public.user_role    as enum ('customer', 'handler');
create type public.claim_status as enum ('new', 'in_review', 'decided');
-- profiles: one row per signed-in person
create table public.profiles (
    id           uuid primary key references auth.users (id) on delete cascade,
    email        text not null unique,
    full_name    text,
    avatar_url   text,
    role         public.user_role,          -- null until the user picks a role
    customer_id  text unique,               -- set only for customer accounts
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);

comment on column public.profiles.role is
    'Chosen once after first sign-in. Handler role requires an allowlisted email.';
-- handler_allowlist: who is allowed to become a Liability Handler
-- (managed by an admin in the Supabase dashboard, never by the app's users)
create table public.handler_allowlist (
    email     text primary key,
    added_by  text,
    added_at  timestamptz not null default now()
);
-- customers: policyholders (seeded from the JSON, or created at sign-up)
create table public.customers (
    customer_id         text primary key,       -- e.g. CUST-1000
    full_name           text,
    vulnerability_flag  boolean not null default false,
    created_at          timestamptz not null default now()
);

alter table public.profiles
    add constraint profiles_customer_fk
    foreign key (customer_id) references public.customers (customer_id)
    on delete set null;
-- policies
create table public.policies (
    policy_number  text primary key,            -- e.g. POL-100000
    customer_id    text not null references public.customers (customer_id),
    brand          text not null,
    cover_type     text not null,
    created_at     timestamptz not null default now()
);

create index policies_customer_idx on public.policies (customer_id);
-- claims: one row per ENOL notification
-- Nested JSON objects (vehicle, third party, injury...) are flattened into
-- columns so they are easy to filter and sort. The original record is kept
-- in raw_payload for traceability.
create table public.claims (
    claim_id                   text primary key,        -- e.g. CLM-2026-000001
    policy_number              text not null references public.policies (policy_number),
    customer_id                text not null references public.customers (customer_id),
    status                     public.claim_status not null default 'new',

    -- when
    enol_timestamp             timestamptz not null,
    loss_datetime              timestamptz,

    -- incident
    location                   text,
    circumstances_text         text not null,
    police_reported            boolean not null default false,

    -- policyholder vehicle
    vehicle_make               text,
    vehicle_model              text,
    vehicle_year               smallint,
    vehicle_commercial_use     boolean not null default false,
    vehicle_drivable           boolean not null default true,

    -- third party
    tp_present                 boolean not null default false,
    tp_represented             boolean not null default false,
    tp_insurer                 text,
    tp_number_of_vehicles      smallint not null default 0,
    tp_injury_indicated        boolean not null default false,

    -- bodily injury
    injury_present             boolean not null default false,
    injury_reported_by         text,
    injury_details             text,
    injury_medical_attention   boolean not null default false,

    -- damage & evidence
    damage_areas               text[] not null default '{}',
    estimated_repair_cost_gbp  numeric(10, 2),            -- null = not yet known
    attachments                jsonb not null default '[]'::jsonb,

    -- ingestion metadata
    source                     text not null default 'online_enol',
    ingestion_event_id         text unique,               -- stops duplicate ingestion
    raw_payload                jsonb not null,
    created_at                 timestamptz not null default now(),
    updated_at                 timestamptz not null default now()
);

create index claims_status_idx          on public.claims (status);
create index claims_enol_timestamp_idx  on public.claims (enol_timestamp desc);
create index claims_customer_idx        on public.claims (customer_id);
create index claims_tp_insurer_idx      on public.claims (tp_insurer);
-- audit_events: append-only history (who did what, when)
create table public.audit_events (
    id           bigint generated always as identity primary key,
    occurred_at  timestamptz not null default now(),
    actor_id     uuid references public.profiles (id) on delete set null,  -- null = system
    actor_email  text,
    action       text not null,          -- e.g. 'role.assigned', 'claim.ingested'
    entity_type  text not null,          -- e.g. 'profile', 'claim'
    entity_id    text not null,
    details      jsonb not null default '{}'::jsonb
);

create index audit_events_entity_idx on public.audit_events (entity_type, entity_id);

-- Make audit_events truly append-only: block UPDATE and DELETE.
create function public.block_audit_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    raise exception 'audit_events is append-only';
end;
$$;

create trigger audit_events_no_update_delete
    before update or delete on public.audit_events
    for each row execute function public.block_audit_changes();
-- Keep updated_at fresh automatically
create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

create trigger profiles_touch  before update on public.profiles
    for each row execute function public.touch_updated_at();
create trigger claims_touch    before update on public.claims
    for each row execute function public.touch_updated_at();
-- Create a profile automatically when someone signs in with Google
-- for the first time. Role stays null until they choose one in the app.
create function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.profiles (id, email, full_name, avatar_url)
    values (
        new.id,
        new.email,
        new.raw_user_meta_data ->> 'full_name',
        new.raw_user_meta_data ->> 'avatar_url'
    );
    return new;
end;
$$;

create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_auth_user();
-- Row Level Security
-- RLS on + no policy = nobody can read/write through the public API.
-- We only open up the one thing the browser genuinely needs: a signed-in
-- user may read their *own* profile.
alter table public.profiles           enable row level security;
alter table public.handler_allowlist  enable row level security;
alter table public.customers          enable row level security;
alter table public.policies           enable row level security;
alter table public.claims             enable row level security;
alter table public.audit_events       enable row level security;

create policy "Users can read their own profile"
    on public.profiles
    for select
    to authenticated
    using ((select auth.uid()) = id);
