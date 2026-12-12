-- What the AI read from each attachment stays in claim_files.ai_text, so the separate
-- claim-level summary isn't needed. Attachments that contradict the customer's account
-- now lower the suggestion's confidence (marking it "uncertain") instead of a column.
alter table public.claim_assessments
    drop column ai_attachment_summary,
    drop column ai_evidence;
