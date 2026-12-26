// The per-user state document: optimistic-concurrency storage and the
// operations agents can run on it. Uses the app's own core modules, so what an
// agent sees and writes is exactly what the student sees in the app.

import { normalizeState, normalizeCourse, findItem, TRACKED, COURSE_COLORS } from '../../js/core/schema.js';
import { computeWeeklyPlan } from '../../js/core/planner.js';
import { buildAgentJSON, buildAgentMarkdown } from '../../js/core/agent.js';
import { buildICS } from '../../js/core/ics.js';
import { isValidISODate } from '../../js/core/dates.js';
import { sameCode } from '../../js/core/lookup.js';
import { fail, MAX_BODY } from './http.js';
import { randomId } from './auth.js';

export async function loadState(db, userId) {
    const row = await db.prepare('SELECT rev, state FROM states WHERE user_id = ?').bind(userId).first();
    return row ? { rev: row.rev, state: JSON.parse(row.state) } : { rev: 0, state: null };
}

/** Writes only if the stored rev still equals baseRev. Returns the new rev, or null on conflict. */
export async function writeState(db, userId, state, baseRev, now = new Date()) {
    const body = JSON.stringify(state);
    if (body.length > MAX_BODY) fail(413, 'too_large', 'הנתונים גדולים מדי (מעל 1MB)');
    const stamp = now.toISOString();
    const res = baseRev === 0
        ? await db.prepare('INSERT INTO states (user_id, rev, state, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT(user_id) DO NOTHING').bind(userId, body, stamp).run()
        : await db.prepare('UPDATE states SET rev = rev + 1, state = ?, updated_at = ? WHERE user_id = ? AND rev = ?').bind(body, stamp, userId, baseRev).run();
    return res.meta.changes === 1 ? baseRev + 1 : null;
}

/** Validates an incoming state document from the app. */
export function acceptState(raw) {
    if (!raw || typeof raw !== 'object' || raw.schemaVersion !== 3 || !Array.isArray(raw.courses)) {
        fail(400, 'bad_state', 'מבנה הנתונים אינו תקין');
    }
    return normalizeState(raw);
}

/** Read-modify-write for agent edits, retried on concurrent writes. */
export async function mutateState(db, userId, fn, now = new Date()) {
    for (let attempt = 0; attempt < 5; attempt++) {
        const { rev, state } = await loadState(db, userId);
        if (!state) fail(404, 'no_state', 'עדיין אין נתונים מסונכרנים. התחברו פעם אחת באפליקציה.');
        const draft = normalizeState(state);
        const stamp = now.toISOString();
        const result = fn(draft, stamp);
        draft.meta = { ...draft.meta, updatedAt: stamp };
        if (await writeState(db, userId, draft, rev, now) !== null) return result;
    }
    fail(409, 'busy', 'הנתונים מתעדכנים כרגע, נסו שוב');
}

// ------------------------------------------------------------------ time

/** A Date whose local getters read the wall-clock time in `timeZone` (the planner uses local dates). */
export function zonedNow(timeZone, now = new Date()) {
    try {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
            timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
        }).formatToParts(now).map(x => [x.type, x.value]));
        const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
        return new Date(wall + now.getTimezoneOffset() * 60_000);
    } catch {
        return now;
    }
}

// ------------------------------------------------------------------ reads

const clampHorizon = h => Math.min(60, Math.max(1, Math.round(Number(h) || 7)));

export function weeklyPlan(state, now, horizonDays = 7) {
    const s = normalizeState(state);
    return buildAgentJSON(computeWeeklyPlan(s, now, { horizonDays: clampHorizon(horizonDays) }), s);
}

export function brief(state, now, horizonDays = 7) {
    const s = normalizeState(state);
    return buildAgentMarkdown(computeWeeklyPlan(s, now, { horizonDays: clampHorizon(horizonDays) }));
}

function counts(state, course) {
    const done = id => !!state.progress[course.id]?.[id]?.done;
    return Object.fromEntries(TRACKED.map(k => [k, { total: course[k].length, done: course[k].filter(i => done(i.id)).length }]));
}

export function listCourses(state) {
    const s = normalizeState(state);
    return s.courses.map(c => ({
        id: c.id, name: c.name, code: c.code || '', instructor: c.instructor || '', time: c.time || '',
        links: c.links.map(l => ({ title: l.title, url: l.url })),
        counts: counts(s, c),
    }));
}

export function getCourse(state, courseId) {
    const s = normalizeState(state);
    const c = s.courses.find(x => x.id === courseId);
    if (!c) fail(404, 'no_course', 'הקורס לא נמצא');
    return { ...c, progress: s.progress[c.id] || {}, counts: counts(s, c) };
}

export function calendar(state, now) {
    return buildICS(normalizeState(state), { now });
}

// ------------------------------------------------------------------ writes

export function applyProgress(draft, { courseId, itemId, done, grade }, stamp) {
    const course = draft.courses.find(c => c.id === courseId);
    if (!course) fail(404, 'no_course', 'הקורס לא נמצא');
    const found = findItem(course, itemId);
    if (!found || !TRACKED.includes(found.kind)) fail(404, 'no_item', 'הפריט לא נמצא בקורס');
    if (done === undefined && grade === undefined) fail(400, 'nothing_to_do', 'צריך לשלוח done או grade');
    const prev = draft.progress[courseId]?.[itemId] || { done: false };
    const next = { ...prev, at: stamp };
    if (done !== undefined) next.done = !!done;
    if (grade !== undefined) {
        if (grade === null) delete next.grade;
        else {
            const g = Number(grade);
            if (!Number.isFinite(g) || g < 0 || g > 100) fail(400, 'bad_grade', 'ציון חייב להיות בין 0 ל-100');
            next.grade = g;
            if (done === undefined) next.done = true;
        }
    }
    draft.progress[courseId] = { ...draft.progress[courseId], [itemId]: next };
    return { courseId, itemId, ...next };
}

export function applyTask(draft, { title, date = '', courseId = '' }, stamp) {
    const t = String(title || '').trim().slice(0, 300);
    if (!t) fail(400, 'no_title', 'למשימה צריך כותרת');
    if (date && !isValidISODate(date)) fail(400, 'bad_date', 'תאריך בפורמט YYYY-MM-DD');
    if (courseId && !draft.courses.some(c => c.id === courseId)) fail(404, 'no_course', 'הקורס לא נמצא');
    const task = { id: randomId('t_'), title: t, date: date || '', courseId: courseId || '', done: false, source: 'agent', createdAt: stamp, updatedAt: stamp };
    draft.tasks.push(task);
    return task;
}

/** An agent adds a whole course (js/core/schema.js format). Refuses a course number the student already has. */
export function applyCourse(draft, raw, stamp) {
    const name = String(raw?.name || '').trim();
    if (!name) fail(400, 'no_name', 'לקורס צריך שם');
    const same = raw.code && draft.courses.find(c => sameCode(c.code, raw.code));
    if (same) fail(409, 'exists', `הקורס כבר קיים: ${same.name} (${same.id})`);
    for (const kind of ['meetings', 'assignments', 'exams']) {
        const bad = (Array.isArray(raw[kind]) ? raw[kind] : []).find(i => i?.date && !isValidISODate(i.date));
        if (bad) fail(400, 'bad_date', `תאריך לא תקין ב-${kind}: ${String(bad.date).slice(0, 20)}. הפורמט הוא YYYY-MM-DD`);
    }
    const { course } = normalizeCourse({ ...raw, id: undefined, source: null, updatedAt: stamp }, new Set(draft.courses.map(c => c.id)));
    if (!raw.color) course.color = COURSE_COLORS[draft.courses.length % COURSE_COLORS.length];
    draft.courses.push(course);
    return { id: course.id, name: course.name, units: course.units.length, meetings: course.meetings.length, assignments: course.assignments.length, exams: course.exams.length };
}
