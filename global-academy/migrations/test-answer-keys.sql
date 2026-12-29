-- Answer keys are scoped to a class + test. No existing marks are changed.
-- This portal has staff-only Auth accounts. On first install, enroll the
-- existing confirmed, non-anonymous staff account(s) as answer-key editors.
-- Add any future staff to test_answer_key_editors explicitly in SQL Editor.
begin;
do $$
begin
  if to_regclass('public.test_answer_key_editors') is null then
    create table public.test_answer_key_editors (
      user_id uuid primary key references auth.users(id) on delete cascade
    );
    insert into public.test_answer_key_editors(user_id)
      select id from auth.users where email_confirmed_at is not null and not is_anonymous;
  end if;
end $$;
alter table public.test_answer_key_editors enable row level security;
revoke all on public.test_answer_key_editors from anon, authenticated;
grant select on public.test_answer_key_editors to anon, authenticated;
drop policy if exists "Key editors read own grant" on public.test_answer_key_editors;
create policy "Key editors read own grant" on public.test_answer_key_editors
  for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.test_answer_keys (
  exam_id bigint not null references public.exams(id) on delete cascade,
  class_id bigint not null references public.classes(id) on delete cascade,
  items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items)='array' and jsonb_array_length(items)<=500 and octet_length(items::text)<=1048576),
  attachment_path text,
  attachment_name text,
  attachment_type text,
  published boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (exam_id,class_id),
  check ((attachment_path is null and attachment_name is null and attachment_type is null)
    or (attachment_path is not null and attachment_name is not null and attachment_type in
      ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document'))),
  check (not published or attachment_path is not null or jsonb_array_length(items)>0)
);
alter table public.test_answer_keys enable row level security;
revoke all on public.test_answer_keys from anon, authenticated;
grant select on public.test_answer_keys to anon, authenticated;
grant insert,update on public.test_answer_keys to authenticated;

-- The legacy shared exam can have one distinct key per class with marks;
-- for all new scoped tests an exact class match is required.
create or replace function public.check_answer_key_scope()
returns trigger language plpgsql set search_path='' as $$
begin
  if not exists (
    select 1 from public.exams e where e.id=new.exam_id
    and (e.class_id=new.class_id or (e.class_id is null and exists (
      select 1 from public.marks m join public.students s on s.id=m.student_id
      where m.exam_id=e.id and s.class_id=new.class_id
    )))
  ) then raise exception 'Answer key must belong to the selected class and exam'; end if;
  if new.attachment_path is not null and
     (new.attachment_path !~ ('^'||new.class_id||'/'||new.exam_id||'/[a-zA-Z0-9-]+\.(pdf|docx)$')
     or char_length(new.attachment_name)>250) then
     raise exception 'Invalid answer key attachment path';
  end if;
  new.updated_at=now();
  return new;
end $$;
drop trigger if exists check_answer_key_scope on public.test_answer_keys;
create trigger check_answer_key_scope before insert or update on public.test_answer_keys
for each row execute function public.check_answer_key_scope();

drop policy if exists "Published keys are readable" on public.test_answer_keys;
create policy "Published keys are readable" on public.test_answer_keys
for select to anon,authenticated using (published and exists(
  select 1 from public.exams e where e.id=test_answer_keys.exam_id
  and (e.class_id=test_answer_keys.class_id or (e.class_id is null and exists(
    select 1 from public.marks m join public.students s on s.id=m.student_id
    where m.exam_id=e.id and s.class_id=test_answer_keys.class_id
  )))
));
drop policy if exists "Staff can read draft keys" on public.test_answer_keys;
create policy "Staff can read draft keys" on public.test_answer_keys for select to authenticated
using (exists(select 1 from public.test_answer_key_editors ed where ed.user_id=(select auth.uid())));
drop policy if exists "Staff can add keys" on public.test_answer_keys;
create policy "Staff can add keys" on public.test_answer_keys for insert to authenticated
with check (exists(select 1 from public.test_answer_key_editors ed where ed.user_id=(select auth.uid())));
drop policy if exists "Staff can edit keys" on public.test_answer_keys;
create policy "Staff can edit keys" on public.test_answer_keys for update to authenticated
using (exists(select 1 from public.test_answer_key_editors ed where ed.user_id=(select auth.uid())))
with check (exists(select 1 from public.test_answer_key_editors ed where ed.user_id=(select auth.uid())));

-- Private bucket: a file can be read only if a published, class-valid key
-- references that exact file, or the caller is an authorized staff editor.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('test-answer-keys','test-answer-keys',false,10485760,
  array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict(id) do nothing;
drop policy if exists "LMS published answer documents" on storage.objects;
create policy "LMS published answer documents" on storage.objects for select to anon,authenticated
using (bucket_id='test-answer-keys' and exists(
  select 1 from public.test_answer_keys k where k.published and k.attachment_path=storage.objects.name
));
drop policy if exists "LMS staff read answer documents" on storage.objects;
create policy "LMS staff read answer documents" on storage.objects for select to authenticated
using (bucket_id='test-answer-keys' and exists(select 1 from public.test_answer_key_editors ed where ed.user_id=(select auth.uid())));
drop policy if exists "LMS staff upload answer documents" on storage.objects;
create policy "LMS staff upload answer documents" on storage.objects for insert to authenticated
with check (bucket_id='test-answer-keys' and name ~ '^[0-9]+/[0-9]+/[a-zA-Z0-9-]+\.(pdf|docx)$' and
  exists(select 1 from public.test_answer_key_editors ed where ed.user_id=(select auth.uid())));
drop policy if exists "LMS staff remove unlinked answer documents" on storage.objects;
create policy "LMS staff remove unlinked answer documents" on storage.objects for delete to authenticated
using (bucket_id='test-answer-keys' and exists(select 1 from public.test_answer_key_editors ed where ed.user_id=(select auth.uid()))
  and not exists(select 1 from public.test_answer_keys k where k.attachment_path=storage.objects.name));
notify pgrst,'reload schema';
commit;
