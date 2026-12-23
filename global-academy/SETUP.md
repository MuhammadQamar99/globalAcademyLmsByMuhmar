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

Lets an exam such as "Chapter 1 Test" belong to Class 10 only. Run this once in the Supabase
SQL Editor. Existing exams stay "All classes" until you edit them.

```sql
alter table exams add column if not exists class_id bigint references classes(id) on delete cascade;
notify pgrst, 'reload schema';
```

Then refresh the site. The Exams tab shows a **For** choice: all classes, or one class. Deleting
a class also deletes the exams that belong only to it.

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
