# Global Academy — Results Portal · Setup Guide

A static website (deploys to **Netlify** free) with a **Supabase** free database.
Students can search results, browse class/school results and see the Top-10 leaderboard.
Admins (open access) can add classes, subjects, students and marks — manually or by
uploading Excel/CSV sheets.

---

## 1. Create the database (Supabase — free)

1. Sign up at **https://supabase.com** → **New project** (any name, e.g. `global-academy`).
   Wait ~2 minutes for it to be ready.
2. In the left sidebar open **SQL Editor** → **New query**.
3. Paste the whole script below → click **Run**.

```sql
-- Global Academy schema
create table if not exists classes (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  created_at timestamptz default now()
);

create table if not exists subjects (
  id         bigint generated always as identity primary key,
  class_id   bigint not null references classes(id) on delete cascade,
  name       text not null,
  created_at timestamptz default now(),
  unique (class_id, name)
);

create table if not exists students (
  id         bigint generated always as identity primary key,
  class_id   bigint not null references classes(id) on delete cascade,
  roll_no    text not null,
  name       text not null,
  created_at timestamptz default now(),
  unique (class_id, roll_no)
);

create table if not exists exams (
  id         bigint generated always as identity primary key,
  name       text not null,
  max_marks  numeric not null check (max_marks > 0),
  exam_date  date,
  created_at timestamptz default now()
);

create table if not exists marks (
  id          bigint generated always as identity primary key,
  student_id  bigint not null references students(id) on delete cascade,
  exam_id     bigint not null references exams(id) on delete cascade,
  subject_id  bigint not null references subjects(id) on delete cascade,
  obtained    numeric not null check (obtained >= 0),
  created_at  timestamptz default now(),
  unique (student_id, exam_id, subject_id)
);

create index if not exists idx_marks_student on marks(student_id);
create index if not exists idx_marks_exam on marks(exam_id);

-- Row-level security: everyone can READ results,
-- only signed-in admins can INSERT/UPDATE/DELETE.
alter table classes  enable row level security;
alter table subjects enable row level security;
alter table students enable row level security;
alter table exams    enable row level security;
alter table marks    enable row level security;

create policy "public read" on classes  for select using (true);
create policy "admin write" on classes  for all    using (auth.uid() is not null) with check (auth.uid() is not null);
create policy "public read" on subjects for select using (true);
create policy "admin write" on subjects for all    using (auth.uid() is not null) with check (auth.uid() is not null);
create policy "public read" on students for select using (true);
create policy "admin write" on students for all    using (auth.uid() is not null) with check (auth.uid() is not null);
create policy "public read" on exams    for select using (true);
create policy "admin write" on exams    for all    using (auth.uid() is not null) with check (auth.uid() is not null);
create policy "public read" on marks    for select using (true);
create policy "admin write" on marks    for all    using (auth.uid() is not null) with check (auth.uid() is not null);
```

> **Already ran the earlier version** (with the open `public write` policies)?
> Run this one-time upgrade instead of re-creating everything:
>
> ```sql
> drop policy if exists "public write" on classes;
> drop policy if exists "public write" on subjects;
> drop policy if exists "public write" on students;
> drop policy if exists "public write" on exams;
> drop policy if exists "public write" on marks;
>
> create policy "admin write" on classes  for all using (auth.uid() is not null) with check (auth.uid() is not null);
> create policy "admin write" on subjects for all using (auth.uid() is not null) with check (auth.uid() is not null);
> create policy "admin write" on students for all using (auth.uid() is not null) with check (auth.uid() is not null);
> create policy "admin write" on exams    for all using (auth.uid() is not null) with check (auth.uid() is not null);
> create policy "admin write" on marks    for all using (auth.uid() is not null) with check (auth.uid() is not null);
> ```

## 2. Get your keys

1. Open your project in the Supabase dashboard.
2. **Easiest:** click the **Connect** button at the top of the page — it shows the
   URL and key ready to copy.
   **Or:** open **Project Settings (⚙ gear icon, bottom of left sidebar) → API Keys**.
3. Copy these two values:
   - **Project URL** — looks like `https://abcdefgh.supabase.co`
   - **Key** — the one labelled **anon / public** (long `eyJ…` string) *or* the
     **`sb_publishable_…`** key (new projects only have this one — it's the same
     thing and works identically)
4. Open `config.js` in this folder and paste them:

> ⚠️ Do **not** use the `service_role` / `sb_secret_…` key — it bypasses all
> security and must never appear in a website. Also don't copy the dashboard URL
> from your browser's address bar; the Project URL is only on that settings page.

```js
window.APP_CONFIG = {
  SUPABASE_URL: "https://xxxx.supabase.co",     // ← Project URL
  SUPABASE_ANON_KEY: "sb_publishable_..."       // ← anon/public or publishable key
};
```

Save the file. Until both values are filled in, the site runs in **demo mode** with sample data
(stored only in that browser) — useful for exploring before going live.

## 3. Create the admin login (Supabase Auth)

The Admin page now requires a real email + password, and the database itself
rejects any write from someone who isn't signed in.

1. Supabase → **Authentication → Users → + Add user**
2. Enter an email and password for yourself (e.g. `admin@globalacademy.edu`),
   leave **Auto Confirm** on → **Create user**.
3. Use those exact credentials on the site's **Admin → Sign In** screen.

Students never see this — the public Results and Leaderboard pages need no login.

**Demo mode note:** before the database is connected, the sign-in screen accepts
any email & password (demo data only lives in that browser anyway).

## 4. Private parent WhatsApp contacts

The Results page includes a weekly progress-report preview on each student's detail page. Admins can save a parent WhatsApp number; it is stored separately from public student data and must never be added to the public `students` table. Run this migration in the Supabase SQL Editor:

```sql
create table if not exists parent_contacts (
  student_id bigint primary key references students(id) on delete cascade,
  whatsapp_phone text not null,
  updated_at timestamptz not null default now()
);
alter table parent_contacts enable row level security;
revoke all on parent_contacts from anon;
grant select, insert, update, delete on parent_contacts to authenticated;
drop policy if exists "admin manages parent contacts" on parent_contacts;
create policy "admin manages parent contacts" on parent_contacts
  for all to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);
```

Only signed-in admins can write to this table. Anonymous users cannot read it. The weekly report does not show a phone number. Use **Print / Save as PDF**, then attach the PDF in WhatsApp; the WhatsApp button prepares a message only and does not send files automatically. Demo mode never stores phone details.

## 5. Different max marks per subject

Lets one exam have, for example, Maths out of 75 and Biology out of 60. Run this once in the
Supabase SQL Editor. It only adds a new table; existing data is not changed.

```sql
create table if not exists exam_subject_max (
  exam_id    bigint not null references exams(id) on delete cascade,
  subject_id bigint not null references subjects(id) on delete cascade,
  max_marks  numeric not null check (max_marks > 0),
  primary key (exam_id, subject_id)
);
alter table exam_subject_max enable row level security;
grant select on exam_subject_max to anon, authenticated;
grant insert, update, delete on exam_subject_max to authenticated;
drop policy if exists "public read" on exam_subject_max;
drop policy if exists "admin write" on exam_subject_max;
create policy "public read" on exam_subject_max for select using (true);
create policy "admin write" on exam_subject_max for all
  using (auth.uid() is not null) with check (auth.uid() is not null);
notify pgrst, 'reload schema';
```

Then refresh the site. Marks Entry shows an **Out of** row under the subject names. Until the
script is run, every subject uses the exam's max marks.

## 6. Exams for one class only

Run `migrations/class-tests.sql` in the existing Supabase SQL Editor before
deploying the new app. It adds the class field if needed, protects new tests
from cross-class marks, and leaves historical data unchanged. Refresh the site.

**Add tests:** Admin → Exams → choose the class, name, date, and maximum
marks per subject. Add as many separately named tests as needed (e.g.
"CS Chapter 6 – Test 1", out of 30; "CS Chapter 6 – MCQs", out of 15).
A new test belongs to one class; old shared exams appear only in classes
with recorded marks. You can assign a legacy exam to a class if none of
its saved marks belong to another class. An empty legacy exam must be
assigned before new marks can be entered.

**Results:** Admin → Marks Entry → select class and test. Fill the subject
column(s) actually tested; leave unrelated subjects empty. For a single
result, use "Add a single result / new student". If a name/roll is already
enrolled in that class, it updates the same student's marks for this test;
otherwise a new student is enrolled. Existing tests are not overwritten.
Blank roll numbers can match exact unique student names or generate a new
AUTO roll; conflicting or ambiguous identities require correction.

**Excel:** select class and test in Import, then upload the sheet. Columns may
be the exact subject name or a generic Marks / Obtained Marks column with
the subject selected above. Preview carefully, correct duplicate or conflicting
identities, then confirm. Re-importing the same student/test/subject updates
that mark rather than adding it twice. "Absent" or "AB" records zero.

**Cumulative leaderboard:** once at least one mark exists for a class and
subject in a test, its maximum counts toward the cumulative total for all
eligible students. A missing mark then scores zero (shown as not recorded),
while an unrelated subject is not included. A test with no results recorded
does not affect rankings. Class rankings use accumulated earned marks;
school rankings use cumulative percentage to fairly compare classes with
different total possible marks. Both display recorded/total tests. On the Results and Leaderboard pages,
select a class, then use **View test** to choose an individual test or
**All tests (cumulative)**. Only the selected class's tests appear, and
unpublished tests show no results yet. Opening a student from an individual
test keeps the same test selected on the marks sheet; the student view can
also switch back to the cumulative sheet.
A student's previously recorded marks remain on the same enrollment.
If a student moves class, keep their old enrollment and create the new
class enrollment rather than moving class-specific grades.

### Student progress and teacher analytics

Open a student from Results or Leaderboard to see a progress dashboard:
test-by-test scores, class average markers, individual test rank, score
and rank changes between complete tests, results recorded, and subject
revision guidance. Select a test or click a score bar for its marks sheet.
Missing published marks count as zero in official rankings; the subject
revision guidance uses recorded marks only.

Sign into **Admin → Analytics**, choose a class and optionally one test.
The dashboard shows the official class average and pass rate (50% or
higher), recorded performance by test and subject, revision suggestions
for recorded averages below 60%, and a support list for recorded averages
below 50% or incomplete marks. Missing/unrecorded results are identified
separately; they are not assumed to be absences. Assessment names help
identify material to revisit, but exact topic/question analysis requires
question-level marks, which this database does not store. All calculations
use already saved data; they do not edit records or send notifications.

### Per-test answer keys and result PDFs

Before deploying the answer-key feature, run
`global-academy/migrations/test-answer-keys.sql` in the existing Supabase
SQL Editor. It creates a private Storage bucket and class/test-scoped key
tables; existing marks are untouched. The portal currently uses staff-only
Auth accounts; the first run authorizes the existing confirmed staff
account(s). If you add another authorized teacher later, explicitly grant
that account in `public.test_answer_key_editors` using the staff Auth UUID
in Supabase. Ordinary signup does not provide answer-key editor privileges.

1. Go to Admin → Answer Keys and choose the class and test.
2. Upload a marking guide as PDF or DOCX (up to 10 MB). To show solutions
   directly in the portal, also add questions manually or import the
   Excel/CSV template: Number, Type (MCQ/Short/Long), Question, Marks,
   Answer, Explanation. Correct/model answers and explanations must come
   from the teacher. The system does not store each student's selected
   answers, so it cannot diagnose their individual wrong selections.
3. Save draft privately, then click Publish after the test. Students can
   use Answer Keys in the navigation or View answer key from a selected
   test. Only published keys/documents are visible without staff login.
   Save as draft to unpublish; replacement documents are versioned.
4. From an individual student's results page choose View test or All tests
   (cumulative), then Preview / Save Result PDF → Print / Save as PDF.
   The report uses that exact scope, including totals, percentage, rank,
   grade and recorded/missing results. Weekly Parent Report remains
   separate and includes the last seven calendar days of published results.
   Only signed-in authorized staff (registered in the staff editor list) see the WhatsApp link. Public viewers can preview and save the report only. The staff link prepares a message; it never sends automatically.

## 7. Deploy to Netlify

**Option A — drag & drop (fastest):**
1. Go to **https://app.netlify.com/drop**
2. Drag this whole folder (`global-academy/`) onto the page.
3. Done — you get a live URL like `https://random-name.netlify.app`.

**Option B — Git:**
1. Push this folder to a GitHub repo.
2. Netlify → **Add new site → Import an existing project** → pick the repo.
3. Build command: *(leave empty)* · Publish directory: `.`

After editing `config.js` later, re-drag the folder (Option A) or push a commit (Option B).

## 8. Using the site

### Admin panel (email + password login)
- **Sign In** — open **Admin** in the menu and log in with the Supabase user you
  created in step 3. Signed-out visitors only see the login form.
- **Classes & Subjects** — add classes, assign subjects to each class.
- **Students** — add one at a time, or use Excel import for bulk. **Edit** corrects a name,
  roll number or class. If you change the class, marks move to the same subjects there;
  you are asked before any mark without a matching subject is deleted.
- **Exams** — e.g. Quiz 1 (20), Midterm (50), Final (100). Max marks applies to every subject unless
  you change it for one subject in the **Out of** row of Marks Entry.
  **Edit** corrects the name, max marks, date or class. An exam for one class only
  appears only for that class.
- **Marks Entry** — pick class + exam → type marks in the grid → Save.
  - If a class has both **Biology** and **Computer** (or Computer Science), they share one
    column. Choose the student's subject next to the mark; later exams remember it, and
    totals count only that subject.
- **Excel Import** — two modes:
  - **Marks sheet**: columns `Roll No, Name, <Subject1>, <Subject2>, …` — headers must match
    the subject names of that class. Download the template button pre-fills current students.
  - **Student roster**: columns `Roll No, Name` — creates missing students, updates names.
  - Accepts `.xlsx`, `.xls` and `.csv`. Empty cells keep existing marks.
  - Biology and Computer stay separate columns in the sheet: fill only the one the student
    takes. A student can't be given both in one exam.

### Students / parents (public pages)
- **Results** — search by name or roll number; or click class chips to browse; tap a
  student for their full marks sheet + exam summary + class position.
- **Leaderboard** — Top 10 school-wide or filtered per class.

## 9. Your logo

Replace `assets/logo.svg` with your Global Academy logo (best: an SVG, or convert a
PNG to SVG; alternatively send the file and update the two `<img src="assets/logo.svg">`
references in `index.html` to your filename).

## 10. Notes

- **Photo capture / OCR** of paper marks sheets is planned for a later version
  (Excel + manual entry ship first).
- **Security model:** the public can *read* results (that's the point of the site),
  but every *write* is checked by Supabase — only the admin account you created
  can add or change data, even if someone bypasses the login screen and calls the
  API directly.
- Data lives in Supabase — clearing your browser cache never loses results.

## 11. Study notes and MCQ practice library

Apply `migrations/study-notes.sql` once in the linked Supabase project before publishing the new frontend. The migration creates a separate resource table and private storage bucket; it does not modify results or existing answer keys. Existing authorized answer-key editors can manage notes. Other signed-in users and unauthenticated visitors cannot write study resources. Only published rows and their linked files are readable by students.

- **Admin → Notes & MCQs:** choose class, subject, chapter/unit and resource type. Select up to 10 files at once (20 MB per file). PDF, DOCX, XLSX, PPTX, CSV, JPG and PNG are accepted.
- Save unpublished drafts, or upload and publish. Edit metadata, publish/unpublish, and remove individual resources. For a replacement file, upload the new version before deleting the old one.
- **Notes** in the main navigation: students can filter by class, subject, chapter and resource type or search by title; PDF and images can be viewed, and all accepted files can be downloaded.
- Subjects belong to their class; a subject with linked materials cannot be deleted until its resources are removed. Do not upload personal student records into the public study library.
- Local demo mode uses browser storage and has a 1 MB/file limit; it does not upload to the live project.

Regression tests: `tests/study-notes.cjs` (jsdom), `tests/study-notes-rls.cjs` (PGlite), and `tests/study-notes-browser.cjs` (Playwright with Chromium) use isolated demo or fictional fixtures.

## Teacher accounts (administrator remains in control)

Run `migrations/teacher-accounts.sql` **after** class tests, answer keys, parent
contacts, and study notes. This migration preserves the existing explicit
`test_answer_key_editors` grant as the administrator allowlist. It changes all
formerly broad authenticated write policies to administrator-only, with narrow
teacher exceptions. Do not re-run the earlier broad “admin write” or parent
contacts policies after this migration. If enabling optional
`exam_subject_max` later, use an admin-only `public.ga_is_admin()` write policy,
never a generic signed-in-user policy.

Deploy `supabase/functions/teacher-admin/index.ts` as the `teacher-admin`
Supabase Edge Function with JWT verification enabled. It independently checks
the verified Auth user against the existing administrator grant; never put
the service-role key in browser JavaScript. The function allows an admin to
create a real email/password teacher login, change assignments/status and
reset the password. No teacher can grant themselves access. Use the
**Admin → Teacher Accounts** page to create the account and privately provide
the initial password. There is no public signup or automatic invitation.
Teacher logins use the same sign-in screen and receive a separate Teacher
Workspace restricted to their assigned subjects. Suspending or revoking a
teacher's assignment immediately blocks writes, even in an old open session.

Teachers may create subject-specific tests, enter and correct scores for
existing enrolled students in assigned class/subject tests, and submit notes
for approval. Empty teacher marks don't delete saved scores. Only the admin
can manage enrollment, edit/delete tests, remove marks, change permissions,
publish resources or answer keys, and use parent contacts/WhatsApp reports.
Previously published material remains public. The existing student results
are public as before; the scope restriction governs editing, not public reads.

## Biology / Computer Science student groups

After `teacher-accounts.sql`, apply `migrations/student-elective-groups.sql`.
The migration adds the optional enrollment attribute `students.elective_group`
(`biology`, `computer`, or unassigned), and automatically identifies a group only
when historical marks identify exactly one elective. It never deletes marks.
Resolve unassigned or mixed-history enrollments from **Admin → Students** using
the group filter and Edit. A group may also be supplied in a roster or marks
spreadsheet as `Group` (Biology or Computer Science). A first unambiguous
elective result entered by an admin establishes the group; teacher accounts
cannot change enrollment groups.

Teacher Workspace calls the authenticated `ga_teacher_roster` RPC for eligible
students only. Its marks RLS policy enforces both class/subject assignment and
the student's group; a computer teacher cannot enter Biology-student scores
and vice versa. Shared subjects cover both groups. Published public results
remain public as before. Existing conflicting historical scores are retained
but excluded from group-based cumulative totals and cannot be accidentally
cleared by the marks grid. The leaderboard has an optional elective filter.

## Private student and parent access

Apply `migrations/parent-portals.sql` and deploy the JWT-verified `family-admin` Supabase Edge Function before publishing the matching frontend. This migration restricts public raw student/mark reads and adds family profiles and verified child links; it does not modify existing marks or notes. Public top-ten leaderboards are generated by a narrow aggregate RPC. Roll numbers and all individual report links are hidden from public leaderboard entries. Published study notes and answer keys remain available.

- Sign in as academy admin, open **Parent Accounts**, and enter the verified parent/student email, name and unique initial password (12 or more characters).
- Use class/name/roll search to select the correct child or authorized siblings. Confirm the relationship before saving; the LMS does not automatically send email or create credentials for every child.
- Share the login privately. The family uses **Student Portal**, chooses a linked child, and can view their marks, test-specific progress and save their own report PDF. They cannot browse other pupils' detailed results or send WhatsApp reports.
- Admin can update the linked children, suspend access or reset the account password. Suspension/reassignment is enforced by database row-level policies, not just the interface. Teacher roster and subject-mark scopes are also enforced on reads.
- Anonymous requests to the student/mark tables are intentionally rejected. Do not restore the old public-read policies; that would expose private results. Use staging/fictional records to test the release and verify DB recovery before production policy changes. Keep backups private and separate from the public repository.

Tests: `parent-portals-rls.cjs`, `parent-portals-ui.cjs`, and `family-admin-handler.mjs`, in addition to the existing teacher and class test suites.
