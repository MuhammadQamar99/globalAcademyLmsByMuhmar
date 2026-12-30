-- Study resource library: published documents readable by visitors;
-- only existing explicitly authorized LMS administrators may manage them.
begin;
create table public.study_notes (
    id uuid primary key default gen_random_uuid(),
    subject_id bigint not null references public.subjects(id) on delete restrict,
    title text not null check (char_length(btrim(title)) between 1 and 180),
    chapter text not null check (char_length(btrim(chapter)) between 1 and 100),
    kind text not null check (kind in ('mcq','notes','worksheet','past_paper','other')),
    description text not null default '' check (char_length(description) <= 2000),
    file_path text not null unique check (file_path ~ '^[a-f0-9-]{36}[.](pdf|docx|xlsx|pptx|csv|jpg|png)$'),
    file_name text not null check (char_length(file_name) between 1 and 255),
    file_type text not null check (file_type in ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation','text/csv','image/jpeg','image/png')),
    file_size bigint not null check (file_size between 1 and 20971520),
    published boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index study_notes_subject_idx on public.study_notes(subject_id);
create index study_notes_published_subject_idx on public.study_notes(subject_id, chapter) where published;
alter table public.study_notes enable row level security;
revoke all on public.study_notes from public, anon, authenticated;
grant select on public.study_notes to anon, authenticated;
grant insert, update, delete on public.study_notes to authenticated;
create policy "Published resources are readable" on public.study_notes for select to anon,authenticated using (published);
create policy "Resource editors read all resources" on public.study_notes for select to authenticated using (exists(select 1 from public.test_answer_key_editors e where e.user_id=(select auth.uid())));
create policy "Resource editors create resources" on public.study_notes for insert to authenticated with check (exists(select 1 from public.test_answer_key_editors e where e.user_id=(select auth.uid())));
create policy "Resource editors update resources" on public.study_notes for update to authenticated using (exists(select 1 from public.test_answer_key_editors e where e.user_id=(select auth.uid()))) with check (exists(select 1 from public.test_answer_key_editors e where e.user_id=(select auth.uid())));
create policy "Resource editors delete resources" on public.study_notes for delete to authenticated using (exists(select 1 from public.test_answer_key_editors e where e.user_id=(select auth.uid())));

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values
('study-notes','study-notes',false,20971520,array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation','text/csv','image/jpeg','image/png']);

create policy "LMS published study files" on storage.objects for select to anon,authenticated
using (bucket_id='study-notes' and exists(select 1 from public.study_notes n where n.file_path=objects.name and n.published));
create policy "LMS resource editors read files" on storage.objects for select to authenticated
using (bucket_id='study-notes' and exists(select 1 from public.test_answer_key_editors e where e.user_id=(select auth.uid())));
create policy "LMS resource editors upload files" on storage.objects for insert to authenticated
with check (bucket_id='study-notes' and name ~ '^[a-f0-9-]{36}[.](pdf|docx|xlsx|pptx|csv|jpg|png)$' and exists(select 1 from public.test_answer_key_editors e where e.user_id=(select auth.uid())));
create policy "LMS resource editors delete unlinked files" on storage.objects for delete to authenticated
using (bucket_id='study-notes' and exists(select 1 from public.test_answer_key_editors e where e.user_id=(select auth.uid())) and not exists(select 1 from public.study_notes n where n.file_path=objects.name));
notify pgrst, 'reload schema';
commit;
