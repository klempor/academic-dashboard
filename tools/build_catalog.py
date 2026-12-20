#!/usr/bin/env python3
"""Validate the community catalog and generate courses/index.json.

Layout:
    courses/<institution folder>/_institution.json          institution id, name, semesters
    courses/<institution folder>/<course folder>/<group>.json  one course file per study group
    courses/<institution folder>/_programs/<slug>.json     degree programs (lists of course files)

Usage:
    python3 tools/build_catalog.py           # validate and write courses/index.json
    python3 tools/build_catalog.py --check   # validate; exit 1 if index.json is stale or invalid
    python3 tools/build_catalog.py --validate  # validate only (CI on pull requests)
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COURSES = ROOT / "courses"
INDEX = COURSES / "index.json"

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
COLLECTIONS = ("units", "meetings", "assignments", "exams", "links")
PROGRESS_FIELDS = ("completed", "grade", "note")

errors: list[str] = []
warnings: list[str] = []


def rel(p: Path) -> str:
    return p.relative_to(COURSES).as_posix()


def valid_date(s) -> bool:
    if not isinstance(s, str) or not DATE_RE.match(s):
        return False
    try:
        date.fromisoformat(s)
        return True
    except ValueError:
        return False


def load_json(p: Path):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception as e:  # noqa: BLE001
        errors.append(f"{rel(p)}: JSON לא תקין ({e})")
        return None


def content_of(course: dict) -> dict:
    """Course content without personal progress: what the hash covers."""
    out = {k: v for k, v in course.items() if k not in ("id", "catalogId")}
    for k in COLLECTIONS:
        if isinstance(out.get(k), list):
            out[k] = [{f: v for f, v in it.items() if f not in PROGRESS_FIELDS} if isinstance(it, dict) else it for it in out[k]]
    return out


def content_hash(course: dict) -> str:
    canon = json.dumps(content_of(course), ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()[:12]


def validate_course(p: Path, d) -> bool:
    where = rel(p)
    ok = True

    def err(msg):
        nonlocal ok
        ok = False
        errors.append(f"{where}: {msg}")

    if not isinstance(d, dict):
        err("הקובץ צריך להכיל אובייקט JSON")
        return False
    if not isinstance(d.get("name"), str) or not d["name"].strip():
        err("חסר name")
    if d.get("color") and not COLOR_RE.match(str(d["color"])):
        warnings.append(f"{where}: color '{d['color']}' אינו בפורמט #rrggbb")
    for k in COLLECTIONS:
        if k in d and not isinstance(d[k], list):
            err(f"{k} צריך להיות רשימה")
    for i, u in enumerate(d.get("units", []) or []):
        if not isinstance(u, dict) or not u.get("title"):
            err(f"units[{i}]: חסר title")
            continue
        s, e = u.get("startWeek"), u.get("endWeek", u.get("startWeek"))
        if not isinstance(s, int) or not isinstance(e, int) or s < 1 or e < s:
            err(f"units[{i}] '{u.get('title')}': startWeek/endWeek לא תקינים ({s}–{e})")
    for k in ("meetings", "assignments", "exams"):
        for i, it in enumerate(d.get(k, []) or []):
            if not isinstance(it, dict):
                err(f"{k}[{i}]: צריך להיות אובייקט")
                continue
            if not it.get("title"):
                err(f"{k}[{i}]: חסר title")
            if it.get("date") and not valid_date(it["date"]):
                err(f"{k}[{i}] '{it.get('title')}': תאריך לא תקין '{it['date']}' (נדרש YYYY-MM-DD)")
            if k != "exams" and not it.get("date"):
                err(f"{k}[{i}] '{it.get('title')}': חסר date")
            for tf in ("time", "endTime"):
                if it.get(tf) and not TIME_RE.match(str(it[tf])):
                    err(f"{k}[{i}] '{it.get('title')}': {tf} לא תקין '{it[tf]}' (נדרש HH:MM)")
    for i, l in enumerate(d.get("links", []) or []):
        if not isinstance(l, dict) or not l.get("url"):
            err(f"links[{i}]: חסר url")
    personal = [f"{k}[{i}].{f}" for k in COLLECTIONS for i, it in enumerate(d.get(k, []) or []) if isinstance(it, dict) for f in PROGRESS_FIELDS if it.get(f) not in (None, False, "")]
    if personal:
        warnings.append(f"{where}: יש בקובץ נתונים אישיים ({', '.join(personal[:3])}…), הם יתעלמו")
    return ok


def ascii_group(stem: str) -> str:
    parts = re.findall(r"[A-Za-z0-9]+", stem)
    return "-".join(parts).lower()[:24] or "g"


def build():
    institutions, courses, programs = [], [], []
    used_ids: set[str] = set()
    by_path: dict[str, dict] = {}

    for inst_dir in sorted(p for p in COURSES.iterdir() if p.is_dir() and not p.name.startswith((".", "_"))):
        meta_path = inst_dir / "_institution.json"
        meta = load_json(meta_path) if meta_path.exists() else None
        if not meta:
            if not meta_path.exists():
                errors.append(f"{inst_dir.name}: חסר _institution.json (id, name, semesters)")
            continue
        inst_id = meta.get("id", "")
        if not SLUG_RE.match(inst_id):
            errors.append(f"{rel(meta_path)}: id '{inst_id}' צריך להיות באותיות לטיניות קטנות, ספרות ומקפים")
            continue
        sems = meta.get("semesters", [])
        for s in sems:
            if not (valid_date(s.get("startDate")) and valid_date(s.get("endDate")) and s["startDate"] < s["endDate"]):
                errors.append(f"{rel(meta_path)}: סמסטר '{s.get('id')}' עם תאריכים לא תקינים")
        current = meta.get("currentSemester") or (sems[-1]["id"] if sems else "")
        institutions.append({
            "id": inst_id, "name": meta.get("name", inst_dir.name), "short": meta.get("short", ""),
            "folder": inst_dir.name, "currentSemester": current, "semesters": sems,
        })
        sem_ids = {s["id"] for s in sems}

        for f in sorted(inst_dir.glob("*/*.json")):
            if f.parent.name.startswith("_") or f.name.startswith("_"):
                continue
            d = load_json(f)
            if d is None or not validate_course(f, d):
                continue
            semester = d.get("semester") or current
            if semester and semester not in sem_ids:
                errors.append(f"{rel(f)}: semester '{semester}' לא מוגדר ב-_institution.json")
            code = str(d.get("code") or "").strip()
            base = d.get("catalogId") or f"{inst_id}-{re.sub(r'[^0-9A-Za-z]', '', code) or ascii_group(f.parent.name)}-{ascii_group(f.stem)}"
            cid = base
            if cid in used_ids:
                cid = f"{base}-{hashlib.sha1(rel(f).encode()).hexdigest()[:4]}"
            used_ids.add(cid)
            entry = {
                "id": cid,
                "path": rel(f),
                "institution": inst_id,
                "semester": semester,
                "code": code,
                "name": d["name"].strip(),
                "group": f.stem,
                "instructor": d.get("instructor", ""),
                "time": d.get("time", ""),
                "emoji": d.get("emoji", ""),
                "color": d.get("color", ""),
                "counts": {k: len(d.get(k, []) or []) for k in ("units", "meetings", "assignments", "exams")},
                "hash": content_hash(d),
            }
            courses.append(entry)
            by_path[f"{inst_dir.name}/{f.parent.name}/{f.name}"] = entry
            by_path[f"{f.parent.name}/{f.name}"] = entry

        for pf in sorted((inst_dir / "_programs").glob("*.json")):
            p = load_json(pf)
            if not p:
                continue
            slug = p.get("id") or pf.stem
            if not SLUG_RE.match(slug):
                errors.append(f"{rel(pf)}: id '{slug}' לא תקין")
                continue
            ids = []
            for ref in p.get("courses", []):
                entry = by_path.get(ref) or next((c for c in courses if c["id"] == ref), None)
                if not entry:
                    errors.append(f"{rel(pf)}: הקורס '{ref}' לא נמצא")
                else:
                    ids.append(entry["id"])
            programs.append({
                "id": f"{inst_id}-{slug}", "name": p.get("name", slug), "description": p.get("description", ""),
                "institution": inst_id, "semester": p.get("semester") or current, "courses": ids, "path": rel(pf),
            })

    return {"version": 1, "institutions": institutions, "courses": courses, "programs": programs}


def main():
    check = "--check" in sys.argv
    validate_only = "--validate" in sys.argv
    index = build()
    for w in warnings:
        print(f"⚠️  {w}")
    if errors:
        for e in errors:
            print(f"❌ {e}")
        print(f"\nנמצאו {len(errors)} שגיאות.")
        sys.exit(1)
    text = json.dumps(index, ensure_ascii=False, indent=1) + "\n"
    current = INDEX.read_text(encoding="utf-8") if INDEX.exists() else ""
    if validate_only:
        print(f"✅ המאגר תקין: {len(index['courses'])} קורסים, {len(index['programs'])} תוכניות")
        return
    if check:
        if current != text:
            print("❌ courses/index.json לא מעודכן. הריצו: python3 tools/build_catalog.py")
            sys.exit(1)
        print(f"✅ המאגר תקין: {len(index['courses'])} קורסים, {len(index['programs'])} תוכניות")
        return
    if current != text:
        INDEX.write_text(text, encoding="utf-8")
    print(f"✅ {len(index['institutions'])} מוסדות, {len(index['courses'])} קורסים, {len(index['programs'])} תוכניות → courses/index.json")


if __name__ == "__main__":
    main()
