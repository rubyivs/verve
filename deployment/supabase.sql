-- Run only in a dedicated project under the account of the study organizer.
create table if not exists public.verve_feedback (
  id bigint generated always as identity primary key,
  created timestamptz not null default now(),
  answers jsonb not null check (jsonb_typeof(answers)='array' and jsonb_array_length(answers)=10),
  score numeric not null check (score between 0 and 100)
);
alter table public.verve_feedback enable row level security;
revoke all on table public.verve_feedback from public, anon, authenticated;
grant select, insert on table public.verve_feedback to service_role;
grant usage, select on sequence public.verve_feedback_id_seq to service_role;
-- No anonymous/authenticated read/write policies. Only server-side secret key.
