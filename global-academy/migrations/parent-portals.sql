-- Private family accounts; public access is limited to aggregate top-ten boards.
-- This migration is additive except for tightening read permissions. No existing
-- marks, students, tests, study resources or attachments are modified.
begin;
create schema if not exists ga_portal_private;
revoke all on schema ga_portal_private from public;
grant usage on schema ga_portal_private to anon,authenticated,service_role;

create table public.family_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 email text not null check(char_length(email) between 3 and 254),
 display_name text not null check(char_length(btrim(display_name)) between 1 and 100),
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create table public.family_students (
 user_id uuid not null references public.family_profiles(user_id) on delete cascade,
 student_id bigint not null references public.students(id) on delete cascade,
 primary key(user_id,student_id)
);
create index family_students_student_idx on public.family_students(student_id);
alter table public.family_profiles enable row level security;
alter table public.family_students enable row level security;
revoke all on public.family_profiles,public.family_students from public,anon,authenticated;
grant select on public.family_profiles,public.family_students to authenticated;
grant select,insert,update,delete on public.family_profiles,public.family_students to service_role;
create policy "Admin or own family profile" on public.family_profiles for select to authenticated
 using (user_id=(select auth.uid()) or (select public.ga_is_admin()));
create policy "Admin or own active child assignments" on public.family_students for select to authenticated
 using ((select public.ga_is_admin()) or (user_id=(select auth.uid()) and exists(
  select 1 from public.family_profiles f where f.user_id=family_students.user_id and f.active)));

-- Only the authenticated admin's server endpoint can create/link accounts.
-- Updates are atomic; suspension immediately revokes child access.
create function public.ga_save_family(p_user_id uuid,p_email text,p_display_name text,p_active boolean,
 p_student_ids bigint[],p_create boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.test_answer_key_editors where user_id=p_user_id)
 or exists(select 1 from public.teacher_profiles where user_id=p_user_id) then
  raise exception 'Staff accounts cannot be managed as family accounts';
 end if;
 if p_student_ids is null or cardinality(p_student_ids)>50 or (p_active and cardinality(p_student_ids)=0)
 or exists(select 1 from unnest(p_student_ids) s(id) left join public.students st on st.id=s.id where st.id is null) then
  raise exception 'Invalid student assignment';
 end if;
 if p_create then
  insert into public.family_profiles(user_id,email,display_name,active)
   values(p_user_id,p_email,p_display_name,p_active);
 else
  update public.family_profiles set display_name=p_display_name,active=p_active where user_id=p_user_id;
  if not found then raise exception 'Family account not found'; end if;
 end if;
 delete from public.family_students where user_id=p_user_id;
 insert into public.family_students(user_id,student_id)
 select p_user_id,id from (select distinct unnest(p_student_ids) id) a;
end$$;
revoke all on function public.ga_save_family(uuid,text,text,boolean,bigint[],boolean) from public,anon,authenticated;
grant execute on function public.ga_save_family(uuid,text,text,boolean,bigint[],boolean) to service_role;

-- Prevent unauthenticated roster/mark downloads, not merely clickable UI links.
drop policy if exists "public read" on public.students;
drop policy if exists "public read" on public.marks;
revoke select on public.students,public.marks from public,anon;
create policy "Family reads own linked students" on public.students for select to authenticated
 using (exists(select 1 from public.family_students f where f.student_id=students.id and f.user_id=(select auth.uid())));
create policy "Family reads own linked marks" on public.marks for select to authenticated
 using (exists(select 1 from public.family_students f where f.student_id=marks.student_id and f.user_id=(select auth.uid())));
create policy "Teacher reads eligible roster" on public.students for select to authenticated
 using (exists(select 1 from public.teacher_subjects a
  join public.teacher_profiles p on p.user_id=a.user_id and p.active
  join public.subjects sj on sj.id=a.subject_id
  where a.user_id=(select auth.uid()) and sj.class_id=students.class_id
  and (public.ga_elective_kind(sj.name) is null or students.elective_group=public.ga_elective_kind(sj.name))));
create policy "Teacher reads assigned subject marks" on public.marks for select to authenticated
 using (public.ga_teacher_mark(student_id,exam_id,subject_id,obtained));

-- A private, non-exposed definer performs the aggregation. No arbitrary
-- student, SQL, filter expression or row offset is accepted. Public output
-- contains only the top ten aggregate rows for each existing leaderboard
-- scope, class/test/subject publication metadata, and no roll numbers or IDs.
-- Own ranks are returned ONLY for family links belonging to auth.uid().
create function ga_portal_private.snapshot()
returns jsonb language sql stable security definer set search_path='' as $$
with published as materialized (
 select distinct st.class_id,m.exam_id,m.subject_id,public.ga_elective_kind(sj.name) kind,
 public.ga_mark_limit(m.exam_id,m.subject_id) maximum
 from public.marks m join public.students st on st.id=m.student_id
 join public.subjects sj on sj.id=m.subject_id and sj.class_id=st.class_id
 join public.exams e on e.id=m.exam_id and (e.class_id=st.class_id or e.class_id is null)
 where public.ga_elective_kind(sj.name) is null or st.elective_group=public.ga_elective_kind(sj.name)
), test_scores as materialized (
 select st.id student_id,st.name,st.class_id,st.elective_group,p.exam_id,
 sum(coalesce(m.obtained,0)) obtained,sum(p.maximum) maximum,
 case when count(m.id)>0 then 1 else 0 end recorded
 from public.students st join published p on p.class_id=st.class_id and (p.kind is null or p.kind=st.elective_group)
 left join public.marks m on m.student_id=st.id and m.exam_id=p.exam_id and m.subject_id=p.subject_id
 group by st.id,st.name,st.class_id,st.elective_group,p.exam_id
), sums as materialized (
 select student_id,name,class_id,elective_group,0::bigint exam_scope,
 sum(obtained) obtained,sum(maximum) maximum,sum(recorded) taken,count(*) tests
 from test_scores group by student_id,name,class_id,elective_group
 union all select student_id,name,class_id,elective_group,exam_id,obtained,maximum,recorded,1 from test_scores
 union all
 select t.student_id,t.name,t.class_id,t.elective_group,-1::bigint,sum(t.obtained),sum(t.maximum),sum(t.recorded),count(*)
 from test_scores t join public.exams e on e.id=t.exam_id
 where e.exam_date between (now() at time zone 'Asia/Karachi')::date-6 and (now() at time zone 'Asia/Karachi')::date
 group by t.student_id,t.name,t.class_id,t.elective_group
), scopes as (
 select s.*,s.class_id scope_class,''::text scope_group from sums s where maximum>0
 union all select s.*,s.class_id,s.elective_group from sums s where maximum>0 and elective_group is not null and exam_scope>=0
 union all select s.*,0::bigint,''::text from sums s where maximum>0 and exam_scope=0
 union all select s.*,0::bigint,s.elective_group from sums s where maximum>0 and exam_scope=0 and elective_group is not null
), ranked as materialized (
 select *,row_number() over(partition by scope_class,exam_scope,scope_group
   order by case when scope_class<>0 then obtained else 0 end desc,obtained/maximum desc,obtained desc,lower(name) collate "C",name collate "C",student_id) position,
 count(*) over(partition by scope_class,exam_scope,scope_group) rank_count
 from scopes
), boards as (
 select scope_class,exam_scope,scope_group,jsonb_agg(jsonb_build_object(
  'name',name,'class_id',class_id,'elective_group',elective_group,'obt',obtained,'mx',maximum,
  'pct',round(100*obtained/maximum,1),'taken',taken,'tests',tests,'rank',position) order by position) entries
 from ranked where position<=10 and exam_scope>=0 group by scope_class,exam_scope,scope_group
), mine as (
 select r.student_id,r.exam_scope,r.position,r.rank_count from ranked r
 join public.family_students fs on fs.student_id=r.student_id and fs.user_id=(select auth.uid())
 join public.family_profiles f on f.user_id=fs.user_id and f.active
 where r.scope_class=r.class_id and r.scope_group=''
)
select jsonb_build_object(
 'published',coalesce((select jsonb_agg(jsonb_build_object('class_id',class_id,'exam_id',exam_id,'subject_id',subject_id)) from published),'[]'::jsonb),
 'boards',coalesce((select jsonb_object_agg(scope_class||'|'||exam_scope||'|'||scope_group,entries) from boards),'{}'::jsonb),
 'own_ranks',coalesce((select jsonb_object_agg(student_id||'|'||exam_scope,jsonb_build_object('rank',position,'count',rank_count)) from mine),'{}'::jsonb))
$$;
revoke all on function ga_portal_private.snapshot() from public;
grant execute on function ga_portal_private.snapshot() to anon,authenticated;
create function public.ga_portal_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
 select ga_portal_private.snapshot()
$$;
revoke all on function public.ga_portal_snapshot() from public;
grant execute on function public.ga_portal_snapshot() to anon,authenticated;

-- Preserve public legacy answer-key access without relying on public marks.
create function ga_portal_private.legacy_test_has_class(p_exam bigint,p_class bigint)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.marks m join public.students st on st.id=m.student_id
  where m.exam_id=p_exam and st.class_id=p_class)
$$;
revoke all on function ga_portal_private.legacy_test_has_class(bigint,bigint) from public;
grant execute on function ga_portal_private.legacy_test_has_class(bigint,bigint) to anon,authenticated;
drop policy if exists "Published keys are readable" on public.test_answer_keys;
create policy "Published keys are readable" on public.test_answer_keys for select to anon,authenticated
using (published and exists(select 1 from public.exams e where e.id=test_answer_keys.exam_id
 and (e.class_id=test_answer_keys.class_id or (e.class_id is null and ga_portal_private.legacy_test_has_class(e.id,test_answer_keys.class_id)))));
-- Future logical-replication streams must not broadcast private tables.
-- RLS applies to Realtime Postgres Changes; there is no public broadcast here.
notify pgrst,'reload schema';
commit;
