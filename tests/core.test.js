import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { addDays, diffDays, startOfWeek, isValidISODate, relativeDays, formatDate, formatDateRange } from '../js/core/dates.js';
import { buildWeeks, weekNumberAt, semesterPosition, courseWeekNumber } from '../js/core/semester.js';
import { normalizeState, migrateV2, createEmptyState, exportCourseFile, SCHEMA_VERSION } from '../js/core/schema.js';
import { computeWeeklyPlan, coursePace, courseSummary } from '../js/core/planner.js';
import { computeGrade, neededExamGrade, weightedAverage } from '../js/core/grades.js';
import { mergeStates, applyCatalogUpdate } from '../js/core/merge.js';
import { buildICS } from '../js/core/ics.js';
import { buildAgentMarkdown, buildAgentJSON } from '../js/core/agent.js';
import { encodeSyncHash, decodeHash, encodeTemplateHash } from '../js/core/share.js';
import LZString from '../js/vendor/lz-string.js';

const NOW = new Date(2026, 11, 20, 10, 0); // Sun 20 Dec 2026, 10:00 local

const V2_STATE = {
    courses: [{
        id: 'c_demo_1', name: 'מבני נתונים', code: '20407', color: '#38bdf8', minRequiredPoints: 18,
        links: [{ id: 'l_1', title: 'אתר', url: 'opal.openu.ac.il', icon: 'fa-globe' }],
        units: [
            { id: 'u_1', title: 'יחידה 1', startWeek: 1, endWeek: 2, completed: true },
            { id: 'u_2', title: 'יחידה 2', startWeek: 3, endWeek: 4, completed: false },
            { id: 'u_3', title: 'יחידה 3', startWeek: 8, endWeek: 9, completed: false },
            { id: 'u_4', title: 'יחידה 4', startWeek: 10, endWeek: 11, completed: false },
        ],
        meetings: [
            { id: 'm_1', title: 'מפגש 1', date: '2026-10-25', time: '16:45', endTime: '18:45', completed: true },
            { id: 'm_2', title: 'מפגש 2', date: '2026-12-22', time: '16:45', endTime: '18:45', completed: false },
        ],
        assignments: [
            { id: 'a_1', title: 'ממ"ן 11', date: '2026-12-15', points: 6, completed: false, grade: null },
            { id: 'a_2', title: 'ממ"ן 12', date: '2026-12-23', points: 6, completed: true, grade: 90 },
            { id: 'a_3', title: 'ממ"ן 13', date: '2027-01-20', points: 6, completed: false },
        ],
    }, {
        id: 'c_demo_1', name: 'כפילות', units: [{ id: 'u_1', title: 'x' }, { id: 'u_1', title: 'y' }],
    }],
    semesterStartDate: '2026-10-25',
    semesterEndDate: '2027-01-31',
    theme: 'royal_indigo',
    weeklyTasksExpanded: true,
};

test('dates', () => {
    assert.equal(addDays('2026-10-25', 7), '2026-11-01');
    assert.equal(addDays('2027-03-26', 3), '2027-03-29'); // across Israeli DST
    assert.equal(diffDays('2026-10-25', '2027-01-31'), 98);
    assert.equal(startOfWeek('2026-12-24'), '2026-12-20');
    assert.ok(isValidISODate('2026-02-28'));
    assert.ok(!isValidISODate('2026-02-30'));
    assert.equal(relativeDays(1), 'מחר');
    assert.equal(formatDate('2026-12-20', 'weekday'), 'יום ראשון, 20 בדצמבר');
});

test('semester weeks', () => {
    const weeks = buildWeeks('2026-10-25', '2027-01-31');
    assert.equal(weeks.length, 15);
    assert.deepEqual(weeks[0], { num: 1, start: '2026-10-25', end: '2026-10-31' });
    assert.equal(weekNumberAt('2026-12-20', '2026-10-25'), 9);
    const pos = semesterPosition({ startDate: '2026-10-25', endDate: '2027-01-31' }, '2026-12-20');
    assert.equal(pos.phase, 'during');
    assert.equal(pos.weekNum, 9);
    assert.equal(semesterPosition({ startDate: '2026-10-25', endDate: '2027-01-31' }, '2026-10-01').phase, 'before');
    // a course from another institution counts weeks from its own start
    assert.equal(courseWeekNumber({ semesterStart: '2026-10-11' }, { startDate: '2026-10-25' }, '2026-12-20'), 11);
});

test('v2 → v3 migration moves progress out of courses and fixes ids', () => {
    const s = migrateV2(V2_STATE, NOW);
    assert.equal(s.schemaVersion, SCHEMA_VERSION);
    assert.equal(s.semester.startDate, '2026-10-25');
    assert.equal(s.settings.appearance, 'dark');
    assert.equal(s.settings.accent, 'indigo');
    assert.equal(s.courses.length, 2);
    assert.notEqual(s.courses[0].id, s.courses[1].id, 'duplicate course ids are repaired');
    const [c] = s.courses;
    assert.ok(!('completed' in c.units[0]), 'flags are removed from content');
    assert.deepEqual(Object.keys(s.progress[c.id]).sort(), ['a_2', 'm_1', 'u_1']);
    assert.equal(s.progress[c.id].a_2.grade, 90);
    assert.equal(c.links[0].url, 'https://opal.openu.ac.il');
    assert.equal(c.links[0].icon, 'globe');
    const dupUnits = s.courses[1].units.map(u => u.id);
    assert.equal(new Set(dupUnits).size, 2);
    // normalising a v3 state is idempotent
    const again = normalizeState(JSON.parse(JSON.stringify(s)), NOW);
    assert.deepEqual(again.courses, s.courses);
    assert.deepEqual(again.progress, s.progress);
});

test('v2 backup array and garbage', () => {
    assert.equal(normalizeState([V2_STATE.courses[0]], NOW).courses.length, 1);
    assert.equal(normalizeState('nope', NOW).courses.length, 0);
    assert.equal(normalizeState({ schemaVersion: 3, courses: [null, 5, { name: '<b>x</b>', color: 'red;}' }] }, NOW).courses[0].color, '#007aff');
});

test('weekly plan buckets and priorities', () => {
    const s = migrateV2(V2_STATE, NOW);
    s.courses[0].exams.push({ id: 'e1', title: 'בחינה', date: '2027-01-05', moed: 'א' });
    s.tasks.push({ id: 't1', title: 'לקנות ספר', date: '', courseId: '', done: false, createdAt: '', updatedAt: '' });
    const plan = computeWeeklyPlan(s, NOW);
    const cid = s.courses[0].id;
    const ids = b => plan.items.filter(i => i.bucket === b && (i.courseId === cid || i.kind === 'task')).map(i => i.id);
    assert.deepEqual(ids('overdue'), ['a_1']);
    assert.deepEqual(ids('lagging'), ['u_2']);
    assert.deepEqual(ids('thisWeek'), ['u_3']);
    assert.deepEqual(ids('dueSoon'), [], 'a_2 is already submitted');
    assert.deepEqual(ids('exam'), ['e1']);
    assert.deepEqual(ids('task'), ['t1']);
    assert.equal(plan.items[0].id, 'a_1', 'overdue first');
    assert.deepEqual(plan.meetings.map(m => m.id), ['m_2']);
    assert.equal(plan.semester.week, 9);
    assert.equal(plan.courses[0].pace, 'LAG');
    assert.equal(plan.courses[0].lagWeeks, 5);
    JSON.stringify(plan); // serialisable
});

test('pace', () => {
    const s = migrateV2(V2_STATE, NOW);
    const c = s.courses[0];
    assert.equal(coursePace(c, s, '2026-10-26').key, 'AHEAD', 'unit 1 done, unit 2 starts in week 3');
    assert.equal(coursePace(c, s, '2026-11-09').key, 'ON_TRACK');
    s.progress[c.id].u_2 = { done: true, at: '' };
    assert.equal(coursePace(c, s, '2026-11-15').key, 'AHEAD');
    const sum = courseSummary(c, s, NOW);
    assert.equal(sum.units.done, 2);
    assert.equal(sum.points.required, 18);
    assert.equal(sum.points.done, 6);
    assert.equal(sum.attendance.attended, 1);
});

test('grades', () => {
    const course = {
        assignments: [{ id: 'a', points: 4 }, { id: 'b', points: 6 }, { id: 'c', points: 5 }],
        exams: [{ id: 'e1', date: '2027-01-05' }, { id: 'e2', date: '2027-02-05' }],
        grading: { examWeight: 70 },
    };
    const g = computeGrade(course, { a: { grade: 80 }, b: { grade: 90 } });
    assert.equal(g.assignmentsAvg, 86);
    assert.equal(g.current, 86);
    assert.equal(g.isFinal, false);
    assert.deepEqual(neededExamGrade(g, 85), { needed: 85, feasible: true });
    const g2 = computeGrade(course, { a: { grade: 80 }, b: { grade: 90 }, e1: { grade: 50 }, e2: { grade: 75 } });
    assert.equal(g2.examGrade, 75, 'latest exam (מועד ב) counts');
    assert.equal(g2.current, 78.3);
    assert.equal(weightedAverage([{ grade: 90, credits: 4 }, { grade: 70, credits: 2 }, { grade: null, credits: 3 }]), 83.3);
});

test('merge: per-item last writer wins, tombstones delete', () => {
    const base = migrateV2(V2_STATE, NOW);
    const a = JSON.parse(JSON.stringify(base));
    const b = JSON.parse(JSON.stringify(base));
    const cid = base.courses[0].id;
    a.progress[cid].u_2 = { done: true, at: '2026-12-20T10:00:00.000Z' };
    b.progress[cid].a_1 = { done: true, at: '2026-12-20T11:00:00.000Z' };
    b.progress[cid].u_1 = { done: false, at: '2026-12-20T12:00:00.000Z' };
    b.tombstones[`c:${base.courses[1].id}`] = '2027-01-01T00:00:00.000Z';
    b.tasks.push({ id: 't9', title: 'x', done: false, updatedAt: '2026-12-20T00:00:00.000Z' });
    const m = mergeStates(a, b);
    assert.equal(m.progress[cid].u_2.done, true);
    assert.equal(m.progress[cid].a_1.done, true);
    assert.equal(m.progress[cid].u_1.done, false);
    assert.equal(m.courses.length, 1);
    assert.equal(m.tasks.length, 1);
    assert.deepEqual(mergeStates(m, a).progress, m.progress, 'merge is idempotent');
});

test('catalog update keeps progress, colour and local items', () => {
    const s = migrateV2(V2_STATE, NOW);
    const local = s.courses[0];
    local.color = '#ff2d55';
    local.units.push({ id: 'u_mine', title: 'שלי', startWeek: 2, endWeek: 2, local: true });
    const catalog = JSON.parse(JSON.stringify(local));
    catalog.color = '#000000';
    catalog.units = catalog.units.filter(u => u.id !== 'u_mine' && u.id !== 'u_4');
    catalog.assignments[2].date = '2027-01-22';
    const { course, removedItemIds } = applyCatalogUpdate(local, catalog, 'now');
    assert.equal(course.color, '#ff2d55');
    assert.ok(course.units.some(u => u.id === 'u_mine'));
    assert.deepEqual(removedItemIds, ['u_4']);
    assert.equal(course.assignments[2].date, '2027-01-22');
});

test('course export for the community strips personal data', () => {
    const s = migrateV2(V2_STATE, NOW);
    const c = s.courses[0];
    const community = exportCourseFile(c, s.progress[c.id], 'community');
    assert.ok(community.assignments.every(a => a.completed === false && !('grade' in a)));
    const personal = exportCourseFile(c, s.progress[c.id], 'personal');
    assert.equal(personal.assignments.find(a => a.id === 'a_2').grade, 90);
    // round trip through the importer keeps progress
    const back = normalizeState({ courses: [personal] }, NOW);
    assert.equal(back.progress[back.courses[0].id].a_2.grade, 90);
});

test('ICS export', () => {
    const s = migrateV2(V2_STATE, NOW);
    const ics = buildICS(s, { now: NOW });
    assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
    assert.match(ics, /DTSTART;TZID=Asia\/Jerusalem:20261222T164500/);
    assert.match(ics, /X-WR-TIMEZONE:Asia\/Jerusalem/);
    assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:Asia\/Jerusalem/);
    assert.ok(!/DTSTART:20\d{6}T/.test(ics), "no floating event times");
    assert.match(ics, /DTSTART;VALUE=DATE:20261215/);
    assert.ok(ics.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75));
    assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 5);
});

test('agent exports', () => {
    const s = migrateV2(V2_STATE, NOW);
    const plan = computeWeeklyPlan(s, NOW);
    const md = buildAgentMarkdown(plan);
    assert.match(md, /באיחור/);
    assert.match(md, /ממ"ן 11/);
    assert.match(md, /הנחיה לעוזר/);
    const json = buildAgentJSON(plan, s);
    assert.equal(json.kind, 'academic-dashboard/weekly-plan');
    assert.equal(json.items.length, plan.items.length);
});

test('sync and template links round-trip; legacy links still work', () => {
    const s = migrateV2(V2_STATE, NOW);
    const back = decodeHash('#' + encodeSyncHash(s));
    assert.equal(back.type, 'sync');
    assert.deepEqual(back.state.progress, s.progress);
    const tpl = decodeHash('#' + encodeTemplateHash(s, { name: 'שנה א' }));
    assert.equal(tpl.type, 'template');
    assert.equal(tpl.name, 'שנה א');
    assert.deepEqual(tpl.state.progress, {});
    assert.equal(tpl.state.courses.length, 2);
    const legacy = decodeHash('#sync=' + LZString.compressToEncodedURIComponent(JSON.stringify(V2_STATE)));
    assert.equal(legacy.type, 'sync');
    assert.equal(legacy.legacy, true);
    assert.equal(legacy.state.courses.length, 2);
    assert.equal(decodeHash('#sync=garbage').type, 'error');
    assert.equal(decodeHash('#/today'), null);
});

test('every community course file loads cleanly', async () => {
    const { readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const files = [];
    const walk = dir => readdirSync(dir).forEach(f => {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) { if (!f.startsWith('_')) walk(p); }
        else if (f.endsWith('.json') && !f.startsWith('_') && f !== 'index.json') files.push(p);
    });
    walk('courses');
    assert.ok(files.length >= 11);
    for (const f of files) {
        const s = normalizeState({ courses: [JSON.parse(readFileSync(f, 'utf8'))] }, NOW);
        assert.equal(s.courses.length, 1, f);
        assert.deepEqual(s.progress, {}, `${f} must not contain personal progress`);
        computeWeeklyPlan(s, NOW);
    }
});

test('empty state', () => {
    const s = createEmptyState(NOW);
    const plan = computeWeeklyPlan(s, NOW);
    assert.equal(plan.items.length, 0);
    assert.match(buildAgentMarkdown(plan), /אין משימות פתוחות/);
});

test('itemsOnDate is chronological; untimed deadlines close the day', async () => {
    const { itemsOnDate } = await import('../js/core/planner.js');
    const s = normalizeState({ schemaVersion: 3, courses: [{ id: 'c', name: 'x',
        meetings: [{ title: 'm8', date: '2026-12-23', time: '08:15' }, { title: 'm16', date: '2026-12-23', time: '16:15' }],
        assignments: [{ title: 'late', date: '2026-12-23', time: '23:59' }, { title: 'noon', date: '2026-12-23', time: '11:15' }, { title: 'untimed', date: '2026-12-23' }],
        exams: [{ title: 'exam', date: '2026-12-23', time: '09:00' }] }] }, NOW);
    assert.deepEqual(itemsOnDate(s, '2026-12-23', NOW).map(e => e.item.title), ['m8', 'exam', 'noon', 'm16', 'late', 'untimed']);
});

test('a date range names the month once when it can', () => {
    assert.equal(formatDateRange('2026-12-20', '2026-12-26'), '20–26 בדצמבר');
    assert.equal(formatDateRange('2026-12-27', '2027-01-02'), '27 בדצמבר – 2 בינואר');
});
