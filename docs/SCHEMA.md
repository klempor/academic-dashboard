# Data schema

Semi (סמי, formerly Academic Dashboard) has three data formats. Machine identifiers keep the original name (`academic-dashboard/weekly-plan`, storage keys).

| Format | Where | Who writes it |
|---|---|---|
| [State v3](#state-v3) | `localStorage['academic_dashboard_v3']`, backups, sync | the app |
| [Course file](#course-file) | `courses/**.json`, course export/import | students, contributors |
| [Weekly plan](#weekly-plan) | AI export, `#dashboard-state`, agent API | the app, read by agents |

The [catalog index](#catalog-index) (`courses/index.json`) is generated from the course files by `tools/build_catalog.py`.

All dates are `YYYY-MM-DD` and times are `HH:MM`, both in the student's local time (Israel). Timestamps (`updatedAt`, `at`) are ISO-8601 UTC.

---

## State v3

```jsonc
{
  "schemaVersion": 3,
  "semester": { "startDate": "2026-10-25", "endDate": "2027-01-31", "name": "סמסטר 2027א", "institution": "openu", "updatedAt": "…" },
  "settings": { "appearance": "system", "accent": "blue", "updatedAt": "…" },   // appearance: system | light | dark
  "courses": [ /* Course (below) */ ],
  "progress": { "<courseId>": { "<itemId>": { "done": true, "grade": 92, "at": "…" } } },
  "tasks": [ { "id": "t_…", "title": "…", "date": "2026-12-21", "courseId": "", "done": false, "updatedAt": "…" } ],
  "tombstones": { "c:<courseId>": "…", "i:<courseId>:<itemId>": "…", "t:<taskId>": "…" },
  "meta": { "createdAt": "…", "updatedAt": "…", "deviceId": "d_…" }
}
```

**Content and progress are separate.** A course holds only shareable content. What the student did (done, grade) lives in `progress`. Because of this split, updating a course from the catalog never touches the student's progress, and a course can be shared without leaking personal data.

### Course

| Field | Type | Notes |
|---|---|---|
| `id` | string | unique; catalog courses use the catalog id (`openu-20277-780-04`) |
| `name` | string | required |
| `code`, `instructor`, `time`, `emoji` | string | optional |
| `color` | `#rrggbb` | |
| `credits` | number | נ״ז |
| `minRequiredPoints` | number | assignment points needed to be eligible for the exam (Open University) |
| `grading.examWeight` | 0–100 | exam share of the final grade; the rest is the assignments' weighted average |
| `semesterStart` | date | only when the course's week 1 differs from `semester.startDate` (another institution) |
| `source` | `{catalogId, hash, path}` | set for catalog courses; `hash` detects updates |
| `units`, `meetings`, `assignments`, `exams`, `links` | arrays | items below |

Item ids are unique within a course across all collections. Any tracked item may carry `local: true`, which marks an item the student added to a catalog course. Catalog updates keep these.

| Collection | Fields |
|---|---|
| `units` | `title`, `startWeek`, `endWeek` (study weeks, 1-based), `hours?` |
| `meetings` | `title`, `date`, `time?`, `endTime?`, `type` (lecture \| tutorial \| lab \| meeting \| other), `location?`, `url?` |
| `assignments` | `title`, `date`, `time?`, `points?`, `mandatory?` |
| `exams` | `title`, `date?`, `time?`, `endTime?`, `moed?` (א \| ב \| ג \| מיוחד), `location?` |
| `links` | `title`, `url`, `icon` (globe \| video \| folder \| chat \| book \| doc \| link) |

### Merging (sync)

`mergeStates(local, remote)` (`js/core/merge.js`) merges two states field by field:

- courses and tasks: per entity, the newer `updatedAt` wins;
- progress: per item, the newer `at` wins;
- deletions: a tombstone deletes the entity unless the entity was updated after the deletion;
- semester and settings: the newer `updatedAt` wins.

Merging is commutative, so two devices that sync in any order converge to the same state.

### Migration from v2

`normalizeState()` accepts a v2 state (`academic_dashboard_state_v2`), a v2 backup array or a v3 state. Inline `completed` and `grade` fields move into `progress`. The v2 key is left untouched, and a snapshot is saved before the migration.

---

## Course file

A course file is what students share and what lives under `courses/`. It is the v2 format, so old exports still import:

```json
{
  "name": "מבוא לבינה מלאכותית",
  "code": "20551",
  "emoji": "🤖",
  "instructor": "שם המנחה",
  "time": "ימי ג׳, 18:00–21:00",
  "color": "#8b5cf6",
  "minRequiredPoints": 14,
  "links": [ { "title": "אתר הקורס", "url": "https://…", "icon": "globe" } ],
  "units": [ { "title": "פרק 3: חיפוש", "startWeek": 1, "endWeek": 2 } ],
  "meetings": [ { "title": "מפגש 1", "date": "2026-11-03", "time": "18:00", "endTime": "21:00", "type": "meeting" } ],
  "assignments": [ { "title": "ממ״ן 11", "date": "2026-11-19", "points": 6 } ],
  "exams": [ { "title": "בחינת גמר", "date": "2027-02-10", "time": "09:00", "moed": "א" } ]
}
```

Optional fields in catalog files:

- `semester`: catalog semester id; defaults to the institution's `currentSemester`.
- `catalogId`: overrides the generated id.

A *personal* export also carries `completed` and `grade` on items. The catalog ignores them, and the build tool warns about them.

---

## Weekly plan

Produced by `computeWeeklyPlan(state, now)` (`js/core/planner.js`). It is the single source of truth for the Today screen, the AI brief and the agent API. The agent JSON wraps it:

```jsonc
{
  "kind": "academic-dashboard/weekly-plan",
  "version": 1,
  "generatedAt": "2026-12-20T10:00:00.000Z",
  "today": "2026-12-20",
  "horizonEnd": "2026-12-27",
  "semester": { "startDate": "…", "endDate": "…", "name": "…", "phase": "during", "week": 9, "totalWeeks": 15, "progressPct": 57, "daysLeft": 42 },
  "counts": { "overdue": 0, "lagging": 1, "dueSoon": 4, "thisWeek": 2, "exams": 1, "meetings": 5, "tasks": 2 },
  "items": [
    { "kind": "assignment", "bucket": "dueSoon", "id": "a_…", "title": "ממ״ן 12", "courseId": "…", "courseName": "…", "courseCode": "20277",
      "dueDate": "2026-12-21", "dueTime": "23:59", "daysLeft": 1, "points": 5, "priority": 87 },
    { "kind": "unit", "bucket": "lagging", "id": "u_…", "title": "יחידה 2", "courseId": "…", "courseName": "…",
      "weeks": [3, 4], "lagWeeks": 5, "dueDate": "2026-11-21", "priority": 90 }
  ],
  "meetings": [ { "kind": "meeting", "id": "…", "title": "הרצאה 6", "courseId": "…", "courseName": "…", "date": "2026-12-21", "time": "10:15", "endTime": "12:00", "type": "lecture", "location": "", "url": "", "attended": false } ],
  "courses": [ { "courseId": "…", "courseName": "…", "courseCode": "20277", "pace": "LAG", "paceLabel": "פיגור שבועיים", "lagWeeks": 2, "studyWeek": 9,
                 "unitsDone": 1, "unitsTotal": 6, "currentUnit": "יחידה 2", "pointsDone": 3, "pointsRequired": 18,
                 "nextExam": { "title": "בחינת גמר", "date": "2027-03-03", "moed": "א" }, "grade": 92 } ],
  "courseDetails": [ { "id": "…", "name": "…", "code": "…", "instructor": "…", "time": "…", "links": [ { "title": "…", "url": "…" } ] } ],
  "notes": { "buckets": { }, "priority": "…" }
}
```

| Bucket | Meaning | Priority |
|---|---|---|
| `overdue` | past-due assignment or task, not done (lookback 60 days) | 100 |
| `exam` | exam within 30 days | 95 − days (≤14 days), else 40 |
| `dueSoon` | assignment due within the horizon | 90 − 3·days |
| `lagging` | unit whose window ended and is not done | 70 + 5·lagWeeks (max 90) |
| `thisWeek` | unit whose window ends this study week | 50 |
| `inProgress` | unit inside its window | 30 |
| `task` | personal task | by date |

---

## Catalog index

`courses/index.json` (generated; do not edit):

```jsonc
{
  "version": 1,
  "institutions": [ { "id": "openu", "name": "האוניברסיטה הפתוחה", "short": "הפתוחה", "folder": "האוניברסיטה הפתוחה", "currentSemester": "2027a",
                      "semesters": [ { "id": "2027a", "name": "סמסטר 2027א", "startDate": "2026-10-25", "endDate": "2027-01-31" } ] } ],
  "courses": [ { "id": "openu-20277-780-04", "path": "האוניברסיטה הפתוחה/20277 - מערכות בסיסי נתונים/780-04.json", "institution": "openu", "semester": "2027a",
                 "code": "20277", "name": "…", "group": "780-04", "instructor": "…", "time": "…", "emoji": "", "color": "#10b981",
                 "counts": { "units": 11, "meetings": 7, "assignments": 5, "exams": 0 }, "hash": "aa9dfef9cdf6" } ],
  "programs": [ { "id": "huji-nutrition-y1-a", "name": "תזונה, שנה א׳, סמסטר א׳", "description": "…", "institution": "huji", "semester": "2027a",
                  "courses": [ "huji-65217-01", "…" ], "path": "…" } ]
}
```

- `hash`: the first 12 hex characters of a SHA-256 over the canonical course content, excluding progress fields. When it changes, students who added the course get an "update available" prompt.
- Program links: `https://klempor.github.io/academic-dashboard/?p=<programId>`.
- Course links: `?c=<courseId>`.
