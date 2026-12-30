-- Global Academy: teacher accounts with an explicit, existing admin allowlist.
-- Keeps all historical results, notes, keys and private contacts intact.
begin;

-- Existing explicit key-editor allowlist is the academy admin allowlist.
-- No auth user is promoted automatically.
do $$begin
 if not exists(select 1 from public.test_answer_key_editors e join auth.users u on u.id=e.user_id where u.email_confirmed_at is not null and not u.is_anonymous) then
   raise exception 'Keep at least one confirmed existing admin before installing teacher accounts';
 end if;
end$$;

create table public.teacher_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 email text not null check(char_length(email) between 3 and 254),
 display_name text not null check(char_length(btrim(display_name)) between 1 and 100),
 active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.teacher_subjects (
 user_id uuid not null references public.teacher_profiles(user_id) on delete cascade,
 subject_id bigint not null references public.subjects(id) on delete cascade,
 primary key(user_id,subject_id)
);
create index teacher_subjects_subject_idx on public.teacher_subjects(subject_id);
alter table public.teacher_profiles enable row level security;
alter table public.teacher_subjects enable row level security;
revoke all on public.teacher_profiles,public.teacher_subjects from public,anon,authenticated;
grant select on public.teacher_profiles,public.teacher_subjects to authenticated;
grant select,insert,update,delete on public.teacher_profiles,public.teacher_subjects to service_role;
grant select on public.test_answer_key_editors to service_role;

create or replace function public.ga_is_admin()
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.test_answer_key_editors where user_id=(select auth.uid()))
$$;
revoke all on function public.ga_is_admin() from public,anon;
grant execute on function public.ga_is_admin() to authenticated,service_role;
create policy "Admin or own teacher profile" on public.teacher_profiles for select to authenticated
using (user_id=(select auth.uid()) or (select public.ga_is_admin()));
create policy "Admin or own teacher assignments" on public.teacher_subjects for select to authenticated
using ((select public.ga_is_admin()) or (user_id=(select auth.uid()) and exists(
 select 1 from public.teacher_profiles p where p.user_id=teacher_subjects.user_id and p.active)));

create function public.ga_teacher_subject(p_subject bigint)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.teacher_subjects a join public.teacher_profiles p using(user_id)
 where a.user_id=(select auth.uid()) and p.active and a.subject_id=p_subject)
$$;
revoke all on function public.ga_teacher_subject(bigint) from public,anon;
grant execute on function public.ga_teacher_subject(bigint) to authenticated;
create function public.ga_active_teacher()
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.teacher_subjects a join public.teacher_profiles p using(user_id)
 where a.user_id=(select auth.uid()) and p.active)
$$;
revoke all on function public.ga_active_teacher() from public,anon;
grant execute on function public.ga_active_teacher() to authenticated;

-- Server-only RPC for account creation and atomic assignment/suspension.
-- The Edge Function verifies the caller against the existing admin allowlist.
create function public.ga_save_teacher(p_user_id uuid,p_email text,p_display_name text,
 p_active boolean,p_subject_ids bigint[],p_create boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.test_answer_key_editors where user_id=p_user_id) then
  raise exception 'Administrator accounts cannot be changed here';
 end if;
 if p_subject_ids is null or cardinality(p_subject_ids)>100 or
    exists(select 1 from unnest(p_subject_ids) s(id) left join public.subjects sj on sj.id=s.id where sj.id is null) then
  raise exception 'Invalid subject assignment';
 end if;
 if p_create then
  insert into public.teacher_profiles(user_id,email,display_name,active) values(p_user_id,p_email,p_display_name,p_active);
 else
  update public.teacher_profiles set display_name=p_display_name,active=p_active,updated_at=now()
   where user_id=p_user_id;
  if not found then raise exception 'Teacher not found'; end if;
 end if;
 delete from public.teacher_subjects where user_id=p_user_id;
 insert into public.teacher_subjects(user_id,subject_id)
 select p_user_id,id from (select distinct unnest(p_subject_ids) id) a;
end$$;
revoke all on function public.ga_save_teacher(uuid,text,text,boolean,bigint[],boolean) from public,anon,authenticated;
grant execute on function public.ga_save_teacher(uuid,text,text,boolean,bigint[],boolean) to service_role;

-- Close the old "any authenticated user is admin" permissions.
do $$declare t text;begin
 foreach t in array array['classes','subjects','students','exams','marks'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('drop policy if exists "admin write" on public.%I', t);
  execute format('create policy "Explicit academy admin writes" on public.%I for all to authenticated using ((select public.ga_is_admin())) with check ((select public.ga_is_admin()))',t);
  execute format('revoke insert,update,delete,truncate,references,trigger on public.%I from anon',t);
  execute format('revoke truncate,references,trigger on public.%I from authenticated',t);
  execute format('grant select on public.%I to anon,authenticated',t);
  execute format('grant insert,update,delete on public.%I to authenticated',t);
 end loop;
end$$;
drop policy if exists "admin manages parent contacts" on public.parent_contacts;
create policy "Admin only private contacts" on public.parent_contacts for all to authenticated
using ((select public.ga_is_admin())) with check ((select public.ga_is_admin()));
revoke all on public.parent_contacts from anon;
revoke truncate,references,trigger on public.parent_contacts from authenticated;
-- If installed later, the setup documentation requires this same admin policy.
do $$begin
 if to_regclass('public.exam_subject_max') is not null then
  drop policy if exists "admin write" on public.exam_subject_max;
  create policy "Explicit academy admin writes" on public.exam_subject_max for all to authenticated
    using ((select public.ga_is_admin())) with check ((select public.ga_is_admin()));
  revoke insert,update,delete,truncate,references,trigger on public.exam_subject_max from anon;
  revoke truncate,references,trigger on public.exam_subject_max from authenticated;
 end if;
end$$;

-- A teacher may create a test only for one assigned subject in its own class.
-- Existing class-wide and legacy tests have NULL subject_id and remain valid.
alter table public.exams add column subject_id bigint references public.subjects(id) on delete restrict;
create index exams_subject_idx on public.exams(subject_id) where subject_id is not null;
create function public.ga_check_exam_subject()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.subject_id is not null then
   if not exists(select 1 from public.subjects s where s.id=new.subject_id and s.class_id=new.class_id) then
    raise exception 'Subject must belong to the exam class';
   end if;
   if tg_op='UPDATE' and exists(select 1 from public.marks m where m.exam_id=old.id and m.subject_id<>new.subject_id) then
    raise exception 'Existing marks do not match the selected subject';
   end if;
 end if;
 return new;
end$$;
create trigger ga_check_exam_subject before insert or update of class_id,subject_id on public.exams
for each row execute function public.ga_check_exam_subject();
create policy "Teacher creates assigned subject tests" on public.exams for insert to authenticated
with check (subject_id is not null and public.ga_teacher_subject(subject_id) and
 max_marks between 0.5 and 500 and char_length(btrim(name)) between 1 and 50 and
 exists(select 1 from public.subjects s where s.id=subject_id and s.class_id=exams.class_id));

-- Teacher corrections only for an assigned subject, a valid same-class enrolled
-- student, and a non-legacy class test. No teacher delete policy.
create function public.ga_mark_limit(p_exam bigint,p_subject bigint)
returns numeric language plpgsql stable security invoker set search_path='' as $$
declare maximum numeric; override_max numeric;
begin
 select e.max_marks into maximum from public.exams e where e.id=p_exam;
 if to_regclass('public.exam_subject_max') is not null then
  execute 'select max_marks from public.exam_subject_max where exam_id=$1 and subject_id=$2'
    into override_max using p_exam,p_subject;
 end if;
 return coalesce(override_max,maximum);
end$$;
revoke all on function public.ga_mark_limit(bigint,bigint) from public,anon;
grant execute on function public.ga_mark_limit(bigint,bigint) to authenticated;
create function public.ga_teacher_mark(p_student bigint,p_exam bigint,p_subject bigint,p_obtained numeric)
returns boolean language sql stable security invoker set search_path='' as $$
 select public.ga_teacher_subject(p_subject) and exists(
   select 1 from public.exams e join public.subjects sj on sj.id=p_subject
   join public.students st on st.id=p_student
   where e.id=p_exam and e.class_id is not null and e.class_id=st.class_id and e.class_id=sj.class_id
   and (e.subject_id is null or e.subject_id=sj.id) and p_obtained>=0 and p_obtained<=public.ga_mark_limit(p_exam,p_subject)
 )
$$;
revoke all on function public.ga_teacher_mark(bigint,bigint,bigint,numeric) from public,anon;
grant execute on function public.ga_teacher_mark(bigint,bigint,bigint,numeric) to authenticated;
create policy "Teacher enters assigned marks" on public.marks for insert to authenticated
with check (public.ga_teacher_mark(student_id,exam_id,subject_id,obtained));
create policy "Teacher corrects assigned marks" on public.marks for update to authenticated
using (public.ga_teacher_mark(student_id,exam_id,subject_id,obtained))
with check (public.ga_teacher_mark(student_id,exam_id,subject_id,obtained));
create function public.ga_check_mark_subject()
returns trigger language plpgsql security invoker set search_path='' as $$
declare locked_subject bigint;
begin
 select subject_id into locked_subject from public.exams where id=new.exam_id;
 if locked_subject is not null and locked_subject<>new.subject_id then
  raise exception 'This is a subject-specific test';
 end if;
 if tg_op='UPDATE' and current_user='authenticated' and not public.ga_is_admin() and
    (new.student_id is distinct from old.student_id or new.exam_id is distinct from old.exam_id or
     new.subject_id is distinct from old.subject_id or new.id is distinct from old.id or
     new.created_at is distinct from old.created_at) then
  raise exception 'Teachers may correct scores but not move historical marks';
 end if;
 return new;
end$$;
create trigger ga_check_mark_subject before insert or update on public.marks
for each row execute function public.ga_check_mark_subject();

-- Teachers submit private resource drafts. Admin alone edits, publishes or
-- removes them. Storage remains private; teachers may clean up only their
-- own uploads that were never linked to a draft.
alter table public.study_notes add column submitted_by uuid references auth.users(id) on delete set null;
create index study_notes_submitted_by_idx on public.study_notes(submitted_by) where submitted_by is not null;
create policy "Teacher reads own assigned drafts" on public.study_notes for select to authenticated
using (submitted_by=(select auth.uid()) and public.ga_teacher_subject(subject_id));
create policy "Teacher submits assigned unpublished draft" on public.study_notes for insert to authenticated
with check (not published and submitted_by=(select auth.uid()) and public.ga_teacher_subject(subject_id));
-- Validate ownership as a separate statement in a trigger, not as a cyclic
-- storage.objects <-> study_notes row-level policy.
create function public.ga_check_teacher_note_file()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user='authenticated' and not public.ga_is_admin() then
   if not exists(select 1 from storage.objects o where o.bucket_id='study-notes' and o.name=new.file_path
     and o.owner_id=(select auth.uid())::text) then
     raise exception 'Upload your own attachment before submitting a draft';
   end if;
 end if;
 return new;
end$$;
create trigger ga_check_teacher_note_file before insert on public.study_notes
for each row execute function public.ga_check_teacher_note_file();
create policy "Teacher uploads own study drafts" on storage.objects for insert to authenticated
with check (bucket_id='study-notes' and name ~ '^[a-f0-9-]{36}[.](pdf|docx|xlsx|pptx|csv|jpg|png)$'
 and owner_id=(select auth.uid())::text and (select public.ga_active_teacher()));
-- Read-own for draft preview and upload cleanup; RLS still prevents public reads.
create policy "Teacher reads own study files" on storage.objects for select to authenticated
using (bucket_id='study-notes' and owner_id=(select auth.uid())::text and (select public.ga_active_teacher()));
-- No teacher DELETE policy: only admin can clean up unlinked uploads,
-- including when an assignment is revoked or a draft was previously published.
notify pgrst,'reload schema';
commit;
