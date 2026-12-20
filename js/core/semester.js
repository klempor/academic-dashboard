// Semester calendar: 7-day study weeks counted from the semester start date.
import { addDays, diffDays, isValidISODate } from './dates.js';

export const MAX_WEEKS = 60;

/** [{ num, start, end }] — week 1 starts on startDate; the last week is the one containing endDate. */
export function buildWeeks(startDate, endDate) {
    if (!isValidISODate(startDate)) return [];
    const end = isValidISODate(endDate) && endDate >= startDate ? endDate : addDays(startDate, 6);
    const count = Math.min(MAX_WEEKS, Math.floor(diffDays(startDate, end) / 7) + 1);
    return Array.from({ length: count }, (_, i) => ({
        num: i + 1,
        start: addDays(startDate, i * 7),
        end: addDays(startDate, i * 7 + 6),
    }));
}

/** Study-week number of a date relative to a start date (may be ≤ 0 before the semester). */
export function weekNumberAt(dateISO, startDate) {
    return Math.floor(diffDays(startDate, dateISO) / 7) + 1;
}

/** Index into `weeks` for a date, clamped to the semester. */
export function weekIndexAt(weeks, dateISO) {
    if (!weeks.length) return 0;
    if (dateISO < weeks[0].start) return 0;
    const idx = weeks.findIndex(w => dateISO >= w.start && dateISO <= w.end);
    return idx === -1 ? weeks.length - 1 : idx;
}

/** Where `today` sits in the semester. */
export function semesterPosition(semester, today) {
    const weeks = buildWeeks(semester.startDate, semester.endDate);
    const total = weeks.length;
    if (!total) return { phase: 'unset', weekNum: 0, totalWeeks: 0, pct: 0, daysLeft: 0 };
    const lastDay = semester.endDate && semester.endDate >= semester.startDate ? semester.endDate : weeks[total - 1].end;
    if (today < semester.startDate) {
        return { phase: 'before', weekNum: 0, totalWeeks: total, pct: 0, daysLeft: diffDays(today, lastDay), daysToStart: diffDays(today, semester.startDate) };
    }
    if (today > lastDay) {
        return { phase: 'after', weekNum: total, totalWeeks: total, pct: 100, daysLeft: 0 };
    }
    const span = Math.max(1, diffDays(semester.startDate, lastDay));
    return {
        phase: 'during',
        weekNum: Math.min(total, weekNumberAt(today, semester.startDate)),
        totalWeeks: total,
        pct: Math.round((diffDays(semester.startDate, today) / span) * 100),
        daysLeft: diffDays(today, lastDay),
    };
}

/** Week 1 for a course: its own semesterStart (courses from another institution) or the global one. */
export function courseStartDate(course, semester) {
    return isValidISODate(course?.semesterStart) ? course.semesterStart : semester.startDate;
}

/** Current study week for a course. */
export function courseWeekNumber(course, semester, today) {
    return weekNumberAt(today, courseStartDate(course, semester));
}

/** Date range of a unit's recommended study window. */
export function unitDateRange(unit, course, semester) {
    const start = courseStartDate(course, semester);
    return {
        start: addDays(start, (unit.startWeek - 1) * 7),
        end: addDays(start, unit.endWeek * 7 - 1),
    };
}
