"""
Margalla Institute of Technology — Marks & Grades Portal
Flask + SQLite backend. Run:  python3 app.py
"""
import os
import sqlite3
import random
from datetime import date, datetime

from flask import (Flask, g, flash, redirect, render_template, request,
                   url_for, session)
from functools import wraps
from urllib.parse import quote
import re

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "marks_portal.db")

app = Flask(__name__)
app.secret_key = os.environ.get("FLASK_SECRET_KEY") or os.urandom(32)

# ---------------------------------------------------------------------------
# Reference data
# ---------------------------------------------------------------------------
CLASS_SUBJECTS = {
    "FSc-I": ["English", "Mathematics", "Physics", "Chemistry", "Computer Science", "Urdu"],
    "FSc-II": ["English", "Mathematics", "Physics", "Chemistry", "Biology", "Urdu"],
    "Matric-II": ["English", "Mathematics", "Physics", "Chemistry", "Computer Science", "Urdu"],
}

GRADE_BANDS = [
    (90.0, "A+", "Outstanding"),
    (80.0, "A",  "Excellent"),
    (70.0, "B",  "Very Good"),
    (60.0, "C",  "Good"),
    (50.0, "D",  "Satisfactory"),
    (0.0,  "F",  "Fail"),
]

SEED_STUDENTS = [
    # (name, class, section)
    ("Ahmed Raza",      "FSc-I",    "A"),
    ("Fatima Khan",     "FSc-I",    "A"),
    ("Bilal Hussain",   "FSc-I",    "A"),
    ("Ayesha Malik",    "FSc-I",    "A"),
    ("Usman Tariq",     "FSc-I",    "B"),
    ("Sana Iqbal",      "FSc-I",    "B"),
    ("Hamza Siddiqui",  "FSc-I",    "B"),
    ("Zara Ahmed",      "FSc-I",    "B"),
    ("Ali Zafar",       "FSc-II",   "A"),
    ("Hira Noor",       "FSc-II",   "A"),
    ("Danish Ali",      "FSc-II",   "A"),
    ("Maria Shah",      "FSc-II",   "A"),
    ("Owais Khan",      "FSc-II",   "B"),
    ("Laiba Farooq",    "FSc-II",   "B"),
    ("Saad Mahmood",    "FSc-II",   "B"),
    ("Anaya Butt",      "FSc-II",   "B"),
    ("Talha Rehman",    "Matric-II", "A"),
    ("Eman Chaudhry",   "Matric-II", "A"),
    ("Faisal Mehmood",  "Matric-II", "A"),
    ("Rabia Aslam",     "Matric-II", "A"),
    ("Junaid Baig",     "Matric-II", "B"),
    ("Nimra Yousuf",    "Matric-II", "B"),
    ("Kashif Nawaz",    "Matric-II", "B"),
    ("Amna Saleem",     "Matric-II", "B"),
]

SEED_EXAMS = [
    ("Quiz 1",    20.0, "2026-10-06"),
    ("Midterm",   50.0, "2026-11-12"),
    ("Final",     100.0, "2026-12-14"),
]

SUBJECT_OFFSET = {
    "Mathematics": -6, "Physics": -4, "Chemistry": -2, "English": 0,
    "Computer Science": 3, "Biology": -1, "Urdu": 7,
}
EXAM_OFFSET = {"Quiz 1": 3, "Midterm": -1, "Final": -3}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def grade_for(pct):
    if pct is None:
        return None
    for cutoff, code, _ in GRADE_BANDS:
        if pct >= cutoff:
            return code
    return "F"


def fmt_num(v):
    """Trim trailing .0 from numbers for display."""
    if v is None:
        return "—"
    try:
        f = float(v)
        return str(int(f)) if f == int(f) else f"{f:g}"
    except (TypeError, ValueError):
        return str(v)


def round1(v):
    return round(v, 1) if v is not None else None


# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------
def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


SCHEMA = """
CREATE TABLE IF NOT EXISTS students (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    roll_no    TEXT UNIQUE NOT NULL,
    name       TEXT NOT NULL,
    class      TEXT NOT NULL,
    section    TEXT NOT NULL DEFAULT 'A',
    parent_phone TEXT,
    created_at TEXT DEFAULT (date('now'))
);
CREATE TABLE IF NOT EXISTS exams (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    max_marks  REAL NOT NULL CHECK (max_marks > 0),
    exam_date  TEXT NOT NULL,
    created_at TEXT DEFAULT (date('now'))
);
CREATE TABLE IF NOT EXISTS marks (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id    INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    exam_id       INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    subject       TEXT NOT NULL,
    marks_obtained REAL NOT NULL CHECK (marks_obtained >= 0),
    entered_at    TEXT DEFAULT (datetime('now')),
    UNIQUE (student_id, exam_id, subject)
);
CREATE INDEX IF NOT EXISTS idx_marks_student ON marks(student_id);
CREATE INDEX IF NOT EXISTS idx_marks_exam ON marks(exam_id);
"""


def seed(db):
    rng = random.Random(42)
    cur = db.cursor()

    roll_counter = 1
    student_ids = []
    for name, cls, sec in SEED_STUDENTS:
        roll = f"MIT-26-{roll_counter:03d}"
        cur.execute(
            "INSERT INTO students (roll_no, name, class, section) VALUES (?,?,?,?)",
            (roll, name, cls, sec),
        )
        student_ids.append((cur.lastrowid, cls))
        roll_counter += 1

    exam_ids = []
    for name, mx, dt in SEED_EXAMS:
        cur.execute(
            "INSERT INTO exams (name, max_marks, exam_date) VALUES (?,?,?)",
            (name, mx, dt),
        )
        exam_ids.append((cur.lastrowid, name, mx))

    for sid, cls in student_ids:
        ability = max(38.0, min(93.0, rng.gauss(67, 13)))
        for eid, ename, mx in exam_ids:
            for subject in CLASS_SUBJECTS[cls]:
                val = (ability + SUBJECT_OFFSET.get(subject, 0)
                       + EXAM_OFFSET.get(ename, 0) + rng.gauss(0, 5))
                val = round(max(0.0, min(float(mx), val)))
                cur.execute(
                    "INSERT INTO marks (student_id, exam_id, subject, marks_obtained) "
                    "VALUES (?,?,?,?)",
                    (sid, eid, subject, val),
                )
    db.commit()


def init_db():
    fresh = not os.path.exists(DB_PATH)
    db = sqlite3.connect(DB_PATH)
    db.executescript(SCHEMA)
    # Upgrade databases created before parent weekly reports were introduced.
    columns = {row[1] for row in db.execute("PRAGMA table_info(students)")}
    if "parent_phone" not in columns:
        db.execute("ALTER TABLE students ADD COLUMN parent_phone TEXT")
    if fresh or db.execute("SELECT COUNT(*) FROM students").fetchone()[0] == 0:
        seed(db)
    db.close()


# ---------------------------------------------------------------------------
# Template helpers
# ---------------------------------------------------------------------------
app.template_filter("trim_zero")(fmt_num)


@app.context_processor
def inject_globals():
    return {
        "today": datetime.now().strftime("%d %b %Y"),
        "today_iso": date.today().isoformat(),
    }


# ---------------------------------------------------------------------------
# Aggregate queries
# ---------------------------------------------------------------------------
def student_totals(db, class_filter=None):
    sql = """
        SELECT s.id, s.roll_no, s.name, s.class, s.section,
               COUNT(m.id) AS entries,
               COALESCE(SUM(m.marks_obtained), 0) AS obt,
               COALESCE(SUM(e.max_marks), 0) AS mx
        FROM students s
        LEFT JOIN marks m ON m.student_id = s.id
        LEFT JOIN exams e ON e.id = m.exam_id
    """
    params = []
    if class_filter:
        sql += " WHERE s.class = ?"
        params.append(class_filter)
    sql += " GROUP BY s.id ORDER BY s.name"
    rows = db.execute(sql, params).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["pct"] = round1(100.0 * d["obt"] / d["mx"]) if d["mx"] else None
        d["grade"] = grade_for(d["pct"])
        out.append(d)
    return out


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.route("/")
def dashboard():
    db = get_db()
    totals = student_totals(db)

    n_students = len(totals)
    n_classes = db.execute("SELECT COUNT(DISTINCT class) FROM students").fetchone()[0]
    n_sections = db.execute(
        "SELECT COUNT(DISTINCT class || section) FROM students").fetchone()[0]
    n_exams = db.execute("SELECT COUNT(*) FROM exams").fetchone()[0]
    n_entries = db.execute("SELECT COUNT(*) FROM marks").fetchone()[0]

    sum_obt = sum(t["obt"] for t in totals)
    sum_mx = sum(t["mx"] for t in totals)
    overall_avg = round1(100.0 * sum_obt / sum_mx) if sum_mx else 0

    with_marks = [t for t in totals if t["pct"] is not None]
    passed = sum(1 for t in with_marks if t["pct"] >= 50)
    pass_rate = round(100.0 * passed / len(with_marks)) if with_marks else 0

    toppers = sorted(with_marks, key=lambda t: t["pct"], reverse=True)[:5]
    top = toppers[0] if toppers else None

    stats = {
        "students": n_students,
        "classes": n_classes,
        "sections": n_sections,
        "exams": n_exams,
        "entries": n_entries,
        "overall_avg": overall_avg if overall_avg is not None else 0,
        "pass_rate": pass_rate,
        "passed": passed,
        "top_pct": top["pct"] if top else "—",
        "top_name": top["name"] if top else "No data",
    }

    # grade distribution
    grade_labels, grade_values = [], []
    for _, code, _ in GRADE_BANDS:
        grade_labels.append(code)
        grade_values.append(sum(1 for t in with_marks if t["grade"] == code))
    grade_max = max(grade_values + [1])

    # exam-wise averages
    exam_rows = db.execute("""
        SELECT e.name, e.exam_date,
               100.0 * SUM(m.marks_obtained) / NULLIF(SUM(e.max_marks), 0) AS avg_pct
        FROM exams e
        JOIN marks m ON m.exam_id = e.id
        GROUP BY e.id
        ORDER BY e.exam_date
    """).fetchall()
    exam_labels = [r["name"] for r in exam_rows]
    exam_values = [round1(r["avg_pct"]) or 0 for r in exam_rows]

    # subject averages
    subj_rows = db.execute("""
        SELECT subject,
               100.0 * SUM(marks_obtained) / NULLIF(SUM(e.max_marks), 0) AS avg_pct
        FROM marks m
        JOIN exams e ON e.id = m.exam_id
        GROUP BY subject
        ORDER BY avg_pct DESC
    """).fetchall()
    subject_labels = [r["subject"] for r in subj_rows]
    subject_values = [round1(r["avg_pct"]) or 0 for r in subj_rows]

    # recent entries
    recent_rows = db.execute("""
        SELECT s.name, s.roll_no, s.class, s.section,
               e.name AS exam, e.max_marks, m.subject, m.marks_obtained
        FROM marks m
        JOIN students s ON s.id = m.student_id
        JOIN exams e ON e.id = m.exam_id
        ORDER BY m.id DESC
        LIMIT 8
    """).fetchall()
    recent = []
    for r in recent_rows:
        d = dict(r)
        d["obt"] = d["marks_obtained"]
        d["maxm"] = d["max_marks"]
        d["pct"] = round1(100.0 * d["marks_obtained"] / d["max_marks"])
        d["grade"] = grade_for(d["pct"])
        recent.append(d)

    return render_template(
        "dashboard.html", active="dashboard", stats=stats,
        grade_labels=grade_labels, grade_values=grade_values, grade_max=grade_max,
        exam_labels=exam_labels, exam_values=exam_values,
        subject_labels=subject_labels, subject_values=subject_values,
        toppers=toppers, recent=recent,
    )


@app.route("/students", methods=["GET", "POST"])
def students():
    db = get_db()
    classes = list(CLASS_SUBJECTS.keys())

    if request.method == "POST":
        name = (request.form.get("name") or "").strip()
        roll_no = (request.form.get("roll_no") or "").strip()
        cls = request.form.get("class") or classes[0]
        sec = request.form.get("section") or "A"
        if not name or not roll_no:
            flash("Name and roll number are required.", "error")
        elif db.execute("SELECT 1 FROM students WHERE roll_no = ?",
                        (roll_no,)).fetchone():
            flash(f"Roll number {roll_no} already exists.", "error")
        else:
            db.execute(
                "INSERT INTO students (roll_no, name, class, section) VALUES (?,?,?,?)",
                (roll_no, name, cls, sec))
            db.commit()
            flash(f"{name} enrolled in {cls}–{sec}.", "success")
        return redirect(url_for("students"))

    q = (request.args.get("q") or "").strip()
    class_f = request.args.get("class") or ""

    sql = """
        SELECT s.id, s.roll_no, s.name, s.class, s.section,
               COUNT(m.id) AS entries,
               COALESCE(SUM(m.marks_obtained), 0) AS obt,
               COALESCE(SUM(e.max_marks), 0) AS mx
        FROM students s
        LEFT JOIN marks m ON m.student_id = s.id
        LEFT JOIN exams e ON e.id = m.exam_id
        WHERE 1 = 1
    """
    params = []
    if q:
        sql += " AND (s.name LIKE ? OR s.roll_no LIKE ?)"
        params += [f"%{q}%", f"%{q}%"]
    if class_f:
        sql += " AND s.class = ?"
        params.append(class_f)
    sql += " GROUP BY s.id ORDER BY s.class, s.section, s.name"

    rows = db.execute(sql, params).fetchall()
    students_list = []
    for r in rows:
        d = dict(r)
        d["pct"] = round1(100.0 * d["obt"] / d["mx"]) if d["mx"] else None
        d["grade"] = grade_for(d["pct"])
        students_list.append(d)

    return render_template("students.html", active="students",
                           students=students_list, classes=classes,
                           q=q, class_f=class_f)


@app.route("/students/<int:sid>")
def student_detail(sid):
    db = get_db()
    s = db.execute("SELECT * FROM students WHERE id = ?", (sid,)).fetchone()
    if not s:
        flash("Student not found.", "error")
        return redirect(url_for("students"))
    s = dict(s)

    exams = [dict(r) for r in db.execute(
        "SELECT * FROM exams ORDER BY exam_date").fetchall()]
    subjects = CLASS_SUBJECTS.get(s["class"], [])

    # totals
    row = db.execute("""
        SELECT COUNT(m.id) AS entries,
               COALESCE(SUM(m.marks_obtained), 0) AS obt,
               COALESCE(SUM(e.max_marks), 0) AS mx
        FROM marks m JOIN exams e ON e.id = m.exam_id
        WHERE m.student_id = ?
    """, (sid,)).fetchone()
    overall_pct = round1(100.0 * row["obt"] / row["mx"]) if row["mx"] else None
    exam_count = db.execute(
        "SELECT COUNT(DISTINCT exam_id) FROM marks WHERE student_id = ?",
        (sid,)).fetchone()[0]
    overall = {"pct": overall_pct, "grade": grade_for(overall_pct),
               "exams": exam_count, "obt": row["obt"], "maxm": row["mx"]}

    # per-exam summary
    ex_rows = db.execute("""
        SELECT e.name, e.exam_date, e.max_marks,
               COALESCE(SUM(m.marks_obtained), 0) AS obt,
               COUNT(m.id) AS n
        FROM exams e
        LEFT JOIN marks m ON m.exam_id = e.id AND m.student_id = ?
        GROUP BY e.id
        HAVING n > 0
        ORDER BY e.exam_date
    """, (sid,)).fetchall()
    exam_summary = []
    for r in ex_rows:
        max_total = r["n"] * r["max_marks"]
        pct = round1(100.0 * r["obt"] / max_total) if max_total else None
        exam_summary.append({"name": r["name"], "exam_date": r["exam_date"],
                             "obt": r["obt"], "max_total": max_total,
                             "pct": pct, "grade": grade_for(pct)})

    # marks sheet: subject rows × exam columns
    marks = db.execute("""
        SELECT m.subject, m.exam_id, m.marks_obtained, e.max_marks, e.name
        FROM marks m JOIN exams e ON e.id = m.exam_id
        WHERE m.student_id = ?
    """, (sid,)).fetchall()

    by_subject = {}
    for m in marks:
        entry = by_subject.setdefault(m["subject"], {
            "cells": {}, "obt": 0.0, "maxm": 0.0})
        entry["cells"][m["name"]] = {"obt": m["marks_obtained"],
                                     "maxm": m["max_marks"]}
        entry["obt"] += m["marks_obtained"]
        entry["maxm"] += m["max_marks"]

    sheet = []
    for sub in subjects:
        e = by_subject.get(sub)
        if not e or not e["maxm"]:
            pct, grade = None, None
            e = e or {"cells": {}, "obt": 0, "maxm": 0}
        else:
            pct = round1(100.0 * e["obt"] / e["maxm"])
            grade = grade_for(pct)
        sheet.append({"subject": sub, "cells": e["cells"], "obt": e["obt"],
                      "maxm": e["maxm"], "pct": pct if pct is not None else 0,
                      "grade": grade or "—"})

    return render_template("student_detail.html", active="students",
                           s=s, overall=overall, exams=exams,
                           exam_summary=exam_summary, sheet=sheet)


def admin_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if not session.get("is_admin"):
            flash("Sign in as an admin to manage private parent contact details.", "error")
            return redirect(url_for("admin_login", next=request.path))
        return view(*args, **kwargs)
    return wrapped


@app.route("/admin/login", methods=["GET", "POST"])
def admin_login():
    if request.method == "POST":
        configured = os.environ.get("ADMIN_PASSWORD")
        if configured and request.form.get("password") == configured:
            session["is_admin"] = True
            flash("Admin access enabled.", "success")
            target = request.form.get("next") or url_for("students")
            return redirect(target if target.startswith("/") and not target.startswith("//") else url_for("students"))
        flash("Invalid password, or ADMIN_PASSWORD is not configured on the server.", "error")
    return render_template("admin_login.html", active="")


@app.route("/admin/logout", methods=["POST"])
def admin_logout():
    session.pop("is_admin", None)
    flash("Signed out of admin mode.", "success")
    return redirect(url_for("students"))


@app.route("/students/<int:sid>/parent", methods=["POST"])
@admin_required
def update_parent_phone(sid):
    phone = (request.form.get("parent_phone") or "").strip()
    # WhatsApp accepts international digits; keep an optional leading +.
    normalized = phone.replace(" ", "").replace("-", "").replace("(", "").replace(")", "")
    if normalized and not re.fullmatch(r"\+?\d{8,15}", normalized):
        flash("Enter the parent's phone in international format, e.g. +923001234567.", "error")
    else:
        get_db().execute("UPDATE students SET parent_phone = ? WHERE id = ?", (normalized or None, sid))
        get_db().commit()
        flash("Parent WhatsApp number saved.", "success")
    return redirect(url_for("student_detail", sid=sid))


@app.route("/students/<int:sid>/weekly-report")
def weekly_report(sid):
    db = get_db()
    student = db.execute("SELECT * FROM students WHERE id = ?", (sid,)).fetchone()
    if not student:
        flash("Student not found.", "error")
        return redirect(url_for("students"))
    items = db.execute("""
        SELECT m.subject, m.marks_obtained, e.max_marks, e.name AS exam_name,
               e.exam_date
        FROM marks m JOIN exams e ON e.id = m.exam_id
        WHERE m.student_id = ? AND date(m.entered_at) >= date('now', '-7 days')
        ORDER BY e.exam_date DESC, m.subject
    """, (sid,)).fetchall()
    total = sum(float(x["marks_obtained"]) for x in items)
    maximum = sum(float(x["max_marks"]) for x in items)
    pct = round(100 * total / maximum, 1) if maximum else None
    message = (f"Weekly progress report for {student['name']} ({student['class']}–{student['section']}): "
               f"{pct}% across {len(items)} subject result(s) recorded in the last 7 days. "
               f"View report: {request.url}")
    phone = (student["parent_phone"] or "").replace("+", "")
    return render_template("weekly_report.html", student=dict(student), items=items,
                           total=total, maximum=maximum, pct=pct, message=message,
                           whatsapp_url="https://wa.me/{}?text={}".format(
                               phone, __import__("urllib.parse", fromlist=["quote"]).quote(message)) if phone else None)


@app.route("/students/<int:sid>/delete", methods=["POST"])
def delete_student(sid):
    db = get_db()
    db.execute("DELETE FROM students WHERE id = ?", (sid,))
    db.commit()
    flash("Student and all their marks deleted.", "success")
    return redirect(url_for("students"))


@app.route("/exams", methods=["GET", "POST"])
def exams():
    db = get_db()
    if request.method == "POST":
        name = (request.form.get("name") or "").strip()
        try:
            mx = float(request.form.get("max_marks") or 0)
        except ValueError:
            mx = 0
        exam_date = request.form.get("exam_date") or date.today().isoformat()
        if not name or mx <= 0:
            flash("Exam name and a positive max marks value are required.", "error")
        else:
            db.execute("INSERT INTO exams (name, max_marks, exam_date) VALUES (?,?,?)",
                       (name, mx, exam_date))
            db.commit()
            flash(f"Exam “{name}” added (max {fmt_num(mx)} marks).", "success")
        return redirect(url_for("exams"))

    rows = db.execute("""
        SELECT e.*, COUNT(m.id) AS entries,
               100.0 * SUM(m.marks_obtained) / NULLIF(SUM(e.max_marks), 0) AS avg_pct
        FROM exams e
        LEFT JOIN marks m ON m.exam_id = e.id
        GROUP BY e.id
        ORDER BY e.exam_date
    """).fetchall()
    exams_list = []
    for r in rows:
        d = dict(r)
        d["avg"] = round1(d["avg_pct"]) if d["avg_pct"] is not None else None
        exams_list.append(d)

    return render_template("exams.html", active="exams", exams=exams_list)


@app.route("/exams/<int:eid>/delete", methods=["POST"])
def delete_exam(eid):
    db = get_db()
    db.execute("DELETE FROM exams WHERE id = ?", (eid,))
    db.commit()
    flash("Exam and its marks deleted.", "success")
    return redirect(url_for("exams"))


@app.route("/marks", methods=["GET", "POST"])
def marks_entry():
    db = get_db()
    classes = list(CLASS_SUBJECTS.keys())

    exam_id = request.values.get("exam_id", type=int)
    class_f = request.values.get("class") or classes[0]
    focus_student = request.values.get("student", type=int)

    if request.method == "POST":
        exam_id = request.form.get("exam_id", type=int)
        class_f = request.form.get("class") or classes[0]
        exam = db.execute("SELECT * FROM exams WHERE id = ?", (exam_id,)).fetchone()
        if not exam:
            flash("Invalid exam selected.", "error")
            return redirect(url_for("marks_entry"))

        subjects = CLASS_SUBJECTS.get(class_f, [])
        saved, errors = 0, []

        for key, raw in request.form.items():
            if "|" not in key:
                continue
            sid_str, subject = key.split("|", 1)
            if subject not in subjects:
                continue
            try:
                sid = int(sid_str)
            except ValueError:
                continue
            raw = (raw or "").strip()
            if raw == "":
                db.execute(
                    "DELETE FROM marks WHERE student_id=? AND exam_id=? AND subject=?",
                    (sid, exam_id, subject))
                continue
            try:
                val = float(raw)
            except ValueError:
                errors.append(f"{subject}: “{raw}” is not a number")
                continue
            if val < 0 or val > float(exam["max_marks"]):
                errors.append(f"{subject}: {val} out of range 0–{exam['max_marks']:g}")
                continue
            db.execute("""
                INSERT INTO marks (student_id, exam_id, subject, marks_obtained)
                VALUES (?,?,?,?)
                ON CONFLICT(student_id, exam_id, subject)
                DO UPDATE SET marks_obtained = excluded.marks_obtained,
                              entered_at = datetime('now')
            """, (sid, exam_id, subject, val))
            saved += 1

        if errors:
            db.rollback()
            flash("Not saved — " + "; ".join(errors[:4]) +
                  (" …" if len(errors) > 4 else ""), "error")
        else:
            db.commit()
            flash(f"Marks saved ({saved} cells updated).", "success")
        return redirect(url_for("marks_entry", exam_id=exam_id, **{"class": class_f}))

    # GET — resolve student focus first (it may switch the class)
    focus = None
    if focus_student:
        fr = db.execute("SELECT * FROM students WHERE id = ?",
                        (focus_student,)).fetchone()
        if fr:
            focus = dict(fr)
            class_f = focus["class"]

    exam = None
    if exam_id:
        exam = db.execute("SELECT * FROM exams WHERE id = ?", (exam_id,)).fetchone()
        exam = dict(exam) if exam else None

    students_of_class = [dict(r) for r in db.execute(
        "SELECT id, roll_no, name, class, section FROM students "
        "WHERE class = ? ORDER BY section, name", (class_f,)).fetchall()]

    existing = {}
    if exam:
        rows = db.execute("""
            SELECT student_id, subject, marks_obtained FROM marks
            WHERE exam_id = ?
        """, (exam["id"],)).fetchall()
        existing = {f"{r['student_id']}|{r['subject']}": fmt_num(r["marks_obtained"])
                    for r in rows}

    all_exams = [dict(r) for r in db.execute(
        "SELECT * FROM exams ORDER BY exam_date").fetchall()]

    return render_template("marks_entry.html", active="marks",
                           exams=all_exams, exam=exam, classes=classes,
                           class_f=class_f, subjects=CLASS_SUBJECTS.get(class_f, []),
                           students_of_class=students_of_class,
                           existing=existing, student=focus)


@app.route("/reports")
def reports():
    db = get_db()
    classes = list(CLASS_SUBJECTS.keys())
    class_f = request.args.get("class") or ""

    # class averages
    cls_rows = db.execute("""
        SELECT s.class,
               100.0 * SUM(m.marks_obtained) / NULLIF(SUM(e.max_marks), 0) AS avg_pct
        FROM students s
        JOIN marks m ON m.student_id = s.id
        JOIN exams e ON e.id = m.exam_id
        GROUP BY s.class
        ORDER BY CASE s.class WHEN 'FSc-I' THEN 1 WHEN 'FSc-II' THEN 2 ELSE 3 END
    """).fetchall()
    class_labels = [r["class"] for r in cls_rows]
    class_values = [round1(r["avg_pct"]) or 0 for r in cls_rows]

    # subject stats
    subj_rows = db.execute("""
        SELECT m.subject,
               COUNT(*) AS entries,
               AVG(100.0 * m.marks_obtained / e.max_marks) AS avg_pct,
               MAX(100.0 * m.marks_obtained / e.max_marks) AS hi_pct,
               MIN(100.0 * m.marks_obtained / e.max_marks) AS lo_pct,
               100.0 * SUM(CASE WHEN 100.0 * m.marks_obtained / e.max_marks >= 50
                                THEN 1 ELSE 0 END) / COUNT(*) AS pass_pct
        FROM marks m
        JOIN exams e ON e.id = m.exam_id
        GROUP BY m.subject
        ORDER BY avg_pct DESC
    """).fetchall()
    subject_stats = [{
        "subject": r["subject"], "entries": r["entries"],
        "avg": round1(r["avg_pct"]), "hi": round1(r["hi_pct"]),
        "lo": round1(r["lo_pct"]), "pass": round(r["pass_pct"]),
    } for r in subj_rows]

    # ranking
    totals = student_totals(db, class_f or None)
    ranking = sorted((t for t in totals if t["pct"] is not None),
                     key=lambda t: t["pct"], reverse=True)

    grade_scale = [{"code": code, "label": label,
                    "range": ("≥ 90%" if code == "A+" else
                              "80 – 89.9%" if code == "A" else
                              "70 – 79.9%" if code == "B" else
                              "60 – 69.9%" if code == "C" else
                              "50 – 59.9%" if code == "D" else
                              "< 50%")}
                   for _, code, label in GRADE_BANDS]

    return render_template("reports.html", active="reports",
                           classes=classes, class_f=class_f,
                           class_labels=class_labels, class_values=class_values,
                           subject_stats=subject_stats, ranking=ranking,
                           grade_scale=grade_scale)


# ---------------------------------------------------------------------------
init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000, debug=False)
