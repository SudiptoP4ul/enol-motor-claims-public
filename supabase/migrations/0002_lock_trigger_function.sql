-- handle_new_auth_user() is only meant to run as a trigger on auth.users.
-- Stop it being callable through the public API (/rest/v1/rpc/...).
revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;
