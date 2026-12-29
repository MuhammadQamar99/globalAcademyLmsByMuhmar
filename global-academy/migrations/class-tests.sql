-- Run once in the existing Supabase project's SQL Editor before deploying.
-- Does not delete/update historical results. Existing NULL class_id exams
-- remain legacy shared exams; new tests always require a class.
begin;
alter table public.exams add column if not exists class_id bigint references public.classes(id) on delete cascade;
create index if not exists idx_exams_class on public.exams(class_id);

create or replace function public.enforce_exam_class()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.class_id is null and (tg_op = 'INSERT' or (tg_op = 'UPDATE' and old.class_id is not null)) then
    raise exception 'Choose a class for this test';
  end if;
  if tg_op = 'UPDATE' and new.class_id is distinct from old.class_id and new.class_id is not null
     and exists (
       select 1 from public.marks m
       join public.students s on s.id = m.student_id
       join public.subjects sj on sj.id = m.subject_id
       where m.exam_id = old.id
         and (s.class_id <> new.class_id or sj.class_id <> new.class_id)
     ) then
    raise exception 'Cannot change class: other classes already have marks for this exam';
  end if;
  return new;
end;
$$;
drop trigger if exists enforce_exam_class on public.exams;
create trigger enforce_exam_class before insert or update of class_id on public.exams
for each row execute function public.enforce_exam_class();

create or replace function public.enforce_mark_exam_class()
returns trigger language plpgsql set search_path = public as $$
declare
  exam_class bigint;
  student_class bigint;
  subject_class bigint;
begin
  select class_id into exam_class from public.exams where id = new.exam_id;
  -- Leave historical shared exam behavior intact; restrict scoped tests.
  if exam_class is not null then
    select class_id into student_class from public.students where id = new.student_id;
    select class_id into subject_class from public.subjects where id = new.subject_id;
    if student_class is distinct from exam_class or subject_class is distinct from exam_class then
      raise exception 'The student and subject must belong to the test class';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists enforce_mark_exam_class on public.marks;
create trigger enforce_mark_exam_class before insert or update on public.marks
for each row execute function public.enforce_mark_exam_class();

create or replace function public.preserve_scoped_test_enrollment()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.class_id is distinct from old.class_id and exists (
    select 1 from public.marks m join public.exams e on e.id=m.exam_id
    where m.student_id=old.id and e.class_id is not null
  ) then
    raise exception 'Keep this enrollment with its test history; add a new enrollment in the other class';
  end if;
  return new;
end;
$$;
drop trigger if exists preserve_scoped_test_enrollment on public.students;
create trigger preserve_scoped_test_enrollment before update of class_id on public.students
for each row execute function public.preserve_scoped_test_enrollment();
notify pgrst, 'reload schema';
commit;
