-- One readable ID per account, in profiles.account_id (was customer_id):
--   customers keep their customer ID (e.g. CUST-1050),
--   handlers get a handler ID in the format H-0001, H-0002, ...
-- ("id" is already the account's internal key, linked to Supabase Auth.)
-- Handler IDs aren't customers, so the plain foreign key becomes a check (below).
alter table public.profiles drop constraint profiles_customer_fk;
alter table public.profiles rename column customer_id to account_id;
alter table public.profiles rename constraint profiles_customer_id_key to profiles_account_id_key;

-- Existing handlers get IDs in the order they joined.
with handlers as (
    select id, row_number() over (order by created_at, id) as n
    from public.profiles where role = 'handler'
)
update public.profiles p
set account_id = 'H-' || lpad(handlers.n::text, 4, '0')
from handlers where p.id = handlers.id;

-- The ID must match the role.
alter table public.profiles add constraint profiles_account_id_format check (
    account_id is null
    or (role = 'customer' and account_id ~ '^CUST-[0-9]+$')
    or (role = 'handler'  and account_id ~ '^H-[0-9]{4,}$')
);

-- A customer's ID must exist in customers (what the foreign key used to guarantee).
create function public.check_profile_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.role = 'customer' and new.account_id is not null
       and not exists (select 1 from public.customers where customer_id = new.account_id) then
        raise exception 'Customer % does not exist', new.account_id;
    end if;
    return new;
end;
$$;

create trigger profiles_account_check
    before insert or update of account_id, role on public.profiles
    for each row execute function public.check_profile_account();
