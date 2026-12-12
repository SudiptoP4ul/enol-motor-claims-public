-- claim_assessments.status: where the claim is in review, next to the AI suggestion
-- and the handler's decision:
--   ready_for_review  (claims.status = new)
--   in_review         (claims.status = in_review: a draft was saved, or a decision reopened)
--   decided           (claims.status = decided)
-- claims.status stays the source; the database copies every change here at once,
-- in the same transaction, so the two can never disagree.
alter table public.claim_assessments
    add column status text not null default 'ready_for_review'
    check (status in ('ready_for_review', 'in_review', 'decided'));

create function public.review_status(claim_state public.claim_status)
returns text
language sql
immutable
set search_path = ''
as $$
    select case claim_state
        when 'new' then 'ready_for_review'
        when 'in_review' then 'in_review'
        else 'decided'
    end;
$$;

-- When a claim's status changes, copy it to its assessment.
create function public.sync_assessment_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    update public.claim_assessments
    set status = public.review_status(new.status)
    where claim_id = new.claim_id;
    return new;
end;
$$;

create trigger claims_status_to_assessment
    after update of status on public.claims
    for each row when (old.status is distinct from new.status)
    execute function public.sync_assessment_status();

-- A new assessment row starts with its claim's current status (and can't be set to anything else).
create function public.set_assessment_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    select public.review_status(c.status) into new.status
    from public.claims c where c.claim_id = new.claim_id;
    return new;
end;
$$;

create trigger assessment_status_from_claim
    before insert or update of status on public.claim_assessments
    for each row execute function public.set_assessment_status();

-- Existing rows.
update public.claim_assessments a
set status = public.review_status(c.status)
from public.claims c where c.claim_id = a.claim_id;
