-- Once a profile has a role, it can never be changed (same Google account, same role).
create function public.prevent_role_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if old.role is not null and new.role is distinct from old.role then
        raise exception 'A role cannot be changed once it has been set';
    end if;
    return new;
end;
$$;

create trigger profiles_role_locked
    before update of role on public.profiles
    for each row execute function public.prevent_role_change();

comment on column public.profiles.role is
    'Chosen once at first sign-in and then locked. Handler eligibility is checked by the API (approved email domains).';

-- Handler eligibility now comes from approved email domains (API setting),
-- so the per-email allowlist is no longer needed.
drop table public.handler_allowlist;
