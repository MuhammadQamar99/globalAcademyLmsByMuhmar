-- Student elective groups. Keep all existing marks, infer only unambiguous histories.
begin;
create function public.ga_elective_kind(p_name text)
returns text language sql immutable security invoker set search_path='' as $$
 select case
  when btrim(regexp_replace(lower(coalesce(p_name,'')),'[^a-z]+',' ','g')) ~ '^bio(logy)?$' then 'biology'
  when btrim(regexp_replace(lower(coalesce(p_name,'')),'[^a-z]+',' ','g')) ~ '^(cs|ict|comp|comput[a-z]*)( (sci|science|sciences|studies))?$' then 'computer'
  else null end
$$;
revoke all on function public.ga_elective_kind(text) from public,anon;
grant execute on function public.ga_elective_kind(text) to authenticated,service_role;
alter table public.students add column elective_group text check(elective_group is null or elective_group in ('biology','computer'));
create index students_class_elective_idx on public.students(class_id,elective_group);
-- A recorded subject, even a zero score, identifies the enrollment group.
-- Missing or contradictory history stays unassigned for administrator review.
with observed as (
 select m.student_id,min(public.ga_elective_kind(sj.name)) as elective_group,
 count(distinct public.ga_elective_kind(sj.name)) as n
 from public.marks m join public.subjects sj on sj.id=m.subject_id
 join public.students st on st.id=m.student_id and st.class_id=sj.class_id
 where public.ga_elective_kind(sj.name) is not null
 group by m.student_id
)
update public.students st set elective_group=o.elective_group
from observed o where st.id=o.student_id and o.n=1 and st.elective_group is null;

-- Read-only, server-scoped teacher roster. Ordinary public results remain
-- publicly visible as before; the privileged teacher workspace does not
-- receive ineligible students from this endpoint.
create function public.ga_teacher_roster()
returns table(subject_id bigint,student_id bigint,class_id bigint,name text,roll_no text,elective_group text)
language sql stable security invoker set search_path='' as $$
 select sj.id,st.id,st.class_id,st.name,st.roll_no,st.elective_group
 from public.teacher_subjects a join public.teacher_profiles p using(user_id)
 join public.subjects sj on sj.id=a.subject_id join public.students st on st.class_id=sj.class_id
 where a.user_id=(select auth.uid()) and p.active
 and (public.ga_elective_kind(sj.name) is null or st.elective_group=public.ga_elective_kind(sj.name))
 order by sj.id,st.roll_no,st.id
$$;
revoke all on function public.ga_teacher_roster() from public,anon;
grant execute on function public.ga_teacher_roster() to authenticated;

-- RLS reuses the existing assignment policy and now also checks elective.
create or replace function public.ga_teacher_mark(p_student bigint,p_exam bigint,p_subject bigint,p_obtained numeric)
returns boolean language sql stable security invoker set search_path='' as $$
 select public.ga_teacher_subject(p_subject) and exists(
   select 1 from public.exams e join public.subjects sj on sj.id=p_subject
   join public.students st on st.id=p_student
   where e.id=p_exam and e.class_id is not null and e.class_id=st.class_id and e.class_id=sj.class_id
   and (e.subject_id is null or e.subject_id=sj.id) and p_obtained>=0 and p_obtained<=public.ga_mark_limit(p_exam,p_subject)
   and (public.ga_elective_kind(sj.name) is null or st.elective_group=public.ga_elective_kind(sj.name))
 )
$$;
-- Protect admin imports and manual writes as well. An admin's first
-- unambiguous elective score can set an unassigned enrollment automatically;
-- a teacher may NEVER assign the group. Historical contradictory scores
-- stay safely stored, but cannot be overwritten by an opposite-group teacher.
create function public.ga_check_elective_mark()
returns trigger language plpgsql security invoker set search_path='' as $$
declare kind text; enrolled text; is_teacher boolean=false;
begin
 select public.ga_elective_kind(sj.name) into kind from public.subjects sj where sj.id=new.subject_id;
 if kind is null then return new; end if;
 if current_user='authenticated' then is_teacher=not public.ga_is_admin(); end if;
 if is_teacher then
   select elective_group into enrolled from public.students where id=new.student_id;
 else
   select elective_group into enrolled from public.students where id=new.student_id for update;
 end if;
 if enrolled is null then
   if is_teacher then raise exception 'The administrator must assign this student to the correct elective group first'; end if;
   if exists(select 1 from public.marks m join public.subjects sj on sj.id=m.subject_id
     where m.student_id=new.student_id and public.ga_elective_kind(sj.name) is not null
     and public.ga_elective_kind(sj.name)<>kind) then
      raise exception 'Review and select the student elective group before changing results';
   end if;
   update public.students set elective_group=kind where id=new.student_id and elective_group is null;
   enrolled=kind;
 end if;
 if enrolled is distinct from kind then
   raise exception 'This student is enrolled in the other elective group. Only the administrator can change their group.';
 end if;
 return new;
end$$;
create trigger ga_check_elective_mark before insert or update of student_id,subject_id,obtained on public.marks
for each row execute function public.ga_check_elective_mark();
notify pgrst,'reload schema';
commit;
