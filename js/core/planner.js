// The single source of truth for "what should I do now?".
// Used by the Today screen, the weekly view, the AI-agent export and (later) the server API,
// so an agent always sees exactly what the student sees.

import { addDays, diffDays, dateTimeOf, todayISO } from './dates.js';
import { courseWeekNumber, semesterPosition, unitDateRange } from './semester.js';
import { computeGrade } from './grades.js';
import { courseEmoji } from './emoji.js';

export const PACE = {
    LAG: { key: 'LAG', label: 'בפיגור' },
    ON_TRACK: { key: 'ON_TRACK', label: 'בקצב' },
    AHEAD: { key: 'AHEAD', label: 'מקדים' },
    DONE: { key: 'DONE', label: 'הושלם' },
    EMPTY: { key: 'EMPTY', label: 'אין יחידות' },
};

export function isDone(state, courseId, itemId) {
    return !!state.progress[courseId]?.[itemId]?.done;
}

export function gradeOf(state, courseId, itemId) {
    const g = state.progress[courseId]?.[itemId]?.grade;
    return g === undefined ? null : g;
}

/** Learning pace for one course. */
export function coursePace(course, state, today) {
    const units = course.units;
    if (!units.length) return { ...PACE.EMPTY, lagWeeks: 0, weekNum: courseWeekNumber(course, state.semester, today) };
    const weekNum = courseWeekNumber(course, state.semester, today);
    const open = units.filter(u => !isDone(state, course.id, u.id));
    if (!open.length) return { ...PACE.DONE, lagWeeks: 0, weekNum };
    const lagWeeks = open.reduce((max, u) => (u.endWeek < weekNum ? Math.max(max, weekNum - u.endWeek) : max), 0);
    if (lagWeeks > 0) return { ...PACE.LAG, lagWeeks, weekNum, label: `פיגור ${lagWeeks === 1 ? 'שבוע' : lagWeeks === 2 ? 'שבועיים' : lagWeeks + ' שב׳'}` };
    if (open[0].startWeek > weekNum) return { ...PACE.AHEAD, lagWeeks: 0, weekNum };
    return { ...PACE.ON_TRACK, lagWeeks: 0, weekNum };
}

/**
 * What to study now, and where that is next to the syllabus.
 * state: empty | done | before | late | track | ahead. courseUnit: where the course is, when that's another unit.
 */
export function studyNow(course, state, pace) {
    const open = course.units.filter(u => !isDone(state, course.id, u.id));
    const unit = open[0] || null;
    if (!unit) return { state: course.units.length ? 'done' : 'empty', unit, courseUnit: null, late: 0 };
    const week = pace.weekNum;
    const at = [...course.units].reverse().find(u => u.startWeek <= week && u.endWeek >= week) || null;
    const late = open.filter(u => u.endWeek < week).length;
    const key = week < 1 ? 'before' : late ? 'late' : unit.startWeek > week ? 'ahead' : 'track';
    return { state: key, unit, courseUnit: at && at.id !== unit.id ? at : null, late };
}

/** Everything the UI shows about one course. */
export function courseSummary(course, state, now = new Date()) {
    const today = todayISO(now);
    const pid = course.id;
    const done = id => isDone(state, pid, id);
    const pace = coursePace(course, state, today);

    const unitsDone = course.units.filter(u => done(u.id)).length;
    const currentUnit = course.units.find(u => !done(u.id)) || null;

    const pointsDone = course.assignments.filter(a => done(a.id)).reduce((s, a) => s + (a.points || 0), 0);
    const pointsTotal = course.assignments.reduce((s, a) => s + (a.points || 0), 0);
    const submitted = course.assignments.filter(a => done(a.id)).length;
    const overdue = course.assignments.filter(a => !done(a.id) && a.date && a.date < today).length;

    const started = m => { const d = dateTimeOf(m.date, m.time); return d && d <= now; };
    const attended = course.meetings.filter(m => done(m.id)).length;
    const missed = course.meetings.filter(m => !done(m.id) && started(m)).length;
    const pastMeetings = attended + missed;

    const nextMeeting = course.meetings.find(m => !done(m.id) && m.date && !started(m)) || null;
    const nextAssignment = course.assignments.find(a => !done(a.id) && a.date >= today) || null;
    const nextExam = course.exams.find(e => e.date && e.date >= today) || null;

    return {
        course,
        pace,
        units: { done: unitsDone, total: course.units.length, pct: pct(unitsDone, course.units.length) },
        currentUnit,
        studyNow: studyNow(course, state, pace),
        points: {
            done: pointsDone,
            total: pointsTotal,
            required: course.minRequiredPoints ?? null,
            pct: course.minRequiredPoints ? Math.min(100, pct(pointsDone, course.minRequiredPoints)) : pct(pointsDone, pointsTotal),
        },
        assignments: { submitted, overdue, pending: course.assignments.length - submitted - overdue, total: course.assignments.length, pct: pct(submitted, course.assignments.length) },
        attendance: { attended, missed, upcoming: course.meetings.length - pastMeetings, total: course.meetings.length, pct: pct(attended, pastMeetings) },
        nextMeeting,
        nextAssignment,
        nextExam,
        daysToExam: nextExam ? diffDays(today, nextExam.date) : null,
        grade: computeGrade(course, state.progress[pid] || {}),
    };
}

function pct(a, b) {
    return b > 0 ? Math.round((a / b) * 100) : 0;
}

/**
 * The weekly plan.
 * Returns plain data (JSON-serialisable) so it can be rendered, exported to agents, or served by an API.
 */
export function computeWeeklyPlan(state, now = new Date(), { horizonDays = 7, examHorizonDays = 30, overdueLookbackDays = 60 } = {}) {
    const today = todayISO(now);
    const horizon = addDays(today, horizonDays - 1);
    const examHorizon = addDays(today, examHorizonDays);
    const lookback = addDays(today, -overdueLookbackDays);
    const sem = semesterPosition(state.semester, today);

    const items = [];
    const meetings = [];
    const courses = [];

    for (const course of state.courses) {
        const ref = { courseId: course.id, courseName: course.name, courseCode: course.code || '', color: course.color, emoji: courseEmoji(course) };
        const summary = courseSummary(course, state, now);
        const weekNum = summary.pace.weekNum;
        courses.push({
            ...ref,
            pace: summary.pace.key,
            paceLabel: summary.pace.label,
            lagWeeks: summary.pace.lagWeeks,
            studyWeek: weekNum,
            unitsDone: summary.units.done,
            unitsTotal: summary.units.total,
            currentUnit: summary.currentUnit?.title || null,
            pointsDone: summary.points.done,
            pointsRequired: summary.points.required,
            nextExam: summary.nextExam ? { title: summary.nextExam.title, date: summary.nextExam.date, moed: summary.nextExam.moed || '' } : null,
            grade: summary.grade.current,
        });

        for (const u of course.units) {
            if (isDone(state, course.id, u.id)) continue;
            const range = unitDateRange(u, course, state.semester);
            if (u.endWeek < weekNum) {
                items.push({ ...ref, kind: 'unit', id: u.id, title: u.title, bucket: 'lagging', lagWeeks: weekNum - u.endWeek, weeks: [u.startWeek, u.endWeek], dueDate: range.end, priority: 70 + Math.min(20, (weekNum - u.endWeek) * 5) });
            } else if (u.startWeek <= weekNum && u.endWeek >= weekNum) {
                items.push({ ...ref, kind: 'unit', id: u.id, title: u.title, bucket: u.endWeek === weekNum ? 'thisWeek' : 'inProgress', weeks: [u.startWeek, u.endWeek], dueDate: range.end, priority: u.endWeek === weekNum ? 50 : 30 });
            }
        }

        for (const a of course.assignments) {
            if (isDone(state, course.id, a.id) || !a.date) continue;
            const days = diffDays(today, a.date);
            if (a.date < today && a.date >= lookback) {
                items.push({ ...ref, kind: 'assignment', id: a.id, title: a.title, bucket: 'overdue', dueDate: a.date, daysLeft: days, points: a.points, priority: 100 });
            } else if (a.date >= today && a.date <= horizon) {
                items.push({ ...ref, kind: 'assignment', id: a.id, title: a.title, bucket: 'dueSoon', dueDate: a.date, dueTime: a.time || '', daysLeft: days, points: a.points, priority: 90 - days * 3 });
            }
        }

        for (const e of course.exams) {
            if (!e.date || e.date < today || e.date > examHorizon) continue;
            const days = diffDays(today, e.date);
            items.push({ ...ref, kind: 'exam', id: e.id, title: e.title, bucket: 'exam', dueDate: e.date, dueTime: e.time || '', daysLeft: days, moed: e.moed || '', location: e.location || '', priority: days <= 14 ? 95 - days : 40 });
        }

        for (const m of course.meetings) {
            if (!m.date || m.date < today || m.date > horizon) continue;
            meetings.push({ ...ref, kind: 'meeting', id: m.id, title: m.title, date: m.date, time: m.time || '', endTime: m.endTime || '', type: m.type || 'meeting', location: m.location || '', url: m.url || '', attended: isDone(state, course.id, m.id) });
        }
    }

    for (const t of state.tasks) {
        if (t.done) continue;
        if (t.date && t.date > horizon) continue;
        const course = state.courses.find(c => c.id === t.courseId);
        items.push({
            kind: 'task', id: t.id, title: t.title, bucket: t.date && t.date < today ? 'overdue' : 'task',
            courseId: course?.id || '', courseName: course?.name || '', courseCode: course?.code || '', color: course?.color || '', emoji: course ? courseEmoji(course) : '',
            dueDate: t.date || '', daysLeft: t.date ? diffDays(today, t.date) : null, priority: t.date ? (t.date <= today ? 85 : 60) : 45,
            ...(t.source === 'agent' ? { byAgent: true } : {}),
        });
    }

    items.sort((a, b) => b.priority - a.priority || (a.dueDate || '9').localeCompare(b.dueDate || '9'));
    meetings.sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));

    const by = bucket => items.filter(i => i.bucket === bucket);
    return {
        generatedAt: now.toISOString(),
        today,
        horizonEnd: horizon,
        semester: {
            startDate: state.semester.startDate,
            endDate: state.semester.endDate,
            name: state.semester.name || '',
            phase: sem.phase,
            week: sem.weekNum,
            totalWeeks: sem.totalWeeks,
            progressPct: sem.pct,
            daysLeft: sem.daysLeft,
        },
        counts: {
            overdue: by('overdue').length,
            lagging: by('lagging').length,
            dueSoon: by('dueSoon').length,
            thisWeek: by('thisWeek').length,
            exams: by('exam').length,
            meetings: meetings.length,
            tasks: by('task').length,
        },
        items,
        meetings,
        courses,
    };
}

/** Everything dated on a given day (for calendars). */
export function itemsOnDate(state, dateISO, now = new Date()) {
    const out = [];
    for (const course of state.courses) {
        const ref = { courseId: course.id, courseName: course.name, color: course.color, emoji: courseEmoji(course) };
        for (const a of course.assignments) if (a.date === dateISO) out.push({ ...ref, kind: 'assignment', item: a, done: isDone(state, course.id, a.id) });
        for (const e of course.exams) if (e.date === dateISO) out.push({ ...ref, kind: 'exam', item: e, done: false });
        for (const m of course.meetings) {
            if (m.date !== dateISO) continue;
            const start = dateTimeOf(m.date, m.time);
            out.push({ ...ref, kind: 'meeting', item: m, done: isDone(state, course.id, m.id), past: !!start && start <= now });
        }
    }
    for (const t of state.tasks) {
        if (t.date !== dateISO) continue;
        const course = state.courses.find(c => c.id === t.courseId);
        out.push({ courseId: course?.id || '', courseName: course?.name || '', color: course?.color || '', emoji: course ? courseEmoji(course) : '', kind: 'task', item: t, done: t.done });
    }
    // Chronological. Untimed exams and tasks open the day; an untimed deadline means end of day.
    const rank = { exam: 0, task: 1, meeting: 2, assignment: 3 };
    const at = e => e.item.time || (e.kind === 'assignment' ? '23:59' : '00:00');
    return out.sort((a, b) => at(a).localeCompare(at(b)) || rank[a.kind] - rank[b.kind]);
}

/** Units whose study window overlaps a week (by course-relative week numbers). */
export function unitsInWeek(state, weekStartISO) {
    const out = [];
    for (const course of state.courses) {
        const weekNum = courseWeekNumber(course, state.semester, weekStartISO);
        for (const u of course.units) {
            if (u.startWeek <= weekNum && u.endWeek >= weekNum) {
                out.push({ courseId: course.id, courseName: course.name, color: course.color, emoji: courseEmoji(course), unit: u, done: isDone(state, course.id, u.id), ending: u.endWeek === weekNum });
            }
        }
    }
    return out;
}

/** Busy-ness score per week: deadlines and exams weigh most. */
export function weeklyLoad(state, weeks) {
    return weeks.map(w => {
        let score = 0;
        for (const c of state.courses) {
            score += c.assignments.filter(a => a.date >= w.start && a.date <= w.end).length * 2;
            score += c.exams.filter(e => e.date >= w.start && e.date <= w.end).length * 4;
        }
        return { ...w, score };
    });
}
