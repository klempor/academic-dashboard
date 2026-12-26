// Open University booklets. The text and table below are written for the test, in the layout of
// the real booklets (which are not ours to redistribute).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/core/booklet.js';
import * as L from '../js/core/lookup.js';
import * as S from '../js/core/syllabus.js';
import { createStore } from '../js/store.js';
import { createActions } from '../js/actions.js';

const HEAD = ['שבוע\nהלימוד', 'תאריכי שבוע הלימוד', 'יחידת הלימוד\nהמומלצת', 'מפגשי ההנחיה*', 'תאריך אחרון למשלוח\nהממ"ן\n(למנחה)'];
const ROWS = [
    HEAD,
    ['1', '12.3.2027-7.3.2027', 'פרק 1 – מבוא', 'מפגש ראשון', ''],
    ['2', '19.3.2027-14.3.2027', 'פרק 2 – תהליכים\nבספר –\nפרקים 3-2', '', ''],
    ['3', '26.3.2027-21.3.2027\n(ג פורים)', 'פרק 2 – תהליכים\nבספר –\nפרקים 3-2', 'מפגש 2', 'ממ"ן 11\n28.3.2027'],
    HEAD, // the table goes on to the next page
    ['4', '2.4.2027-28.3.2027', 'פרק 3 – זיכרון', '', 'ממ"ח 01\n4.4.2027\nממ"ן 12\n11.4.2027'],
    ['5', '9.4.2027-4.4.2027', 'חזרה', 'מפגש שלישי', ''],
];
const TEXT = `האוניברסיטה הפתוחה
20594
מערכות הפעלה
חוברת הקורס – אביב 2027ב
2. חובה להגיש מטלות במשקל מינימלי של 12 נקודות לפחות.
ציון של 60 נקודות לפחות בבחינת הגמר.
ממ"ן 11 | 1
מטלת מנחה (ממ"ן) 11
הקורס: 20594 - מערכות הפעלה
חומר הלימוד למטלה: פרקים 2-1 | נושא המטלה: תהליכים
מספר השאלות: 4 | משקל המטלה: 5 נקודות (חובה)
סמסטר: 2027ב | מועד אחרון להגשה: 28.3.2027
שאלה 1 - 25 נקודות
מטלת מחשב (ממ"ח) 01
מספר השאלות: 20 | משקל המטלה: 3 נקודות
סמסטר: 2027ב | מועד אחרון להגשה: 04.2027.04
מטלת מנחה (ממ"ן) 12
מספר השאלות: 2 | משקל המטלה: 7 נקודות
סמסטר: 2027ב | מועד אחרון להגשה: 12.4.2027`;

test('booklet: weeks, merged topics, assignments with weights, required points', () => {
    const d = B.parseBooklet({ text: TEXT, rows: ROWS });
    assert.equal(d.code, '20594');
    assert.equal(d.name, 'מערכות הפעלה');
    assert.deepEqual(d.term, { year: 2027, term: 'b' });
    assert.deepEqual(d.semester, { startDate: '2027-03-07', endDate: '2027-04-09' });
    assert.deepEqual(d.units, [
        { title: 'פרק 1 – מבוא', startWeek: 1, endWeek: 1 },
        { title: 'פרק 2 – תהליכים · בספר: פרקים 2–3', startWeek: 2, endWeek: 3 },
        { title: 'פרק 3 – זיכרון', startWeek: 4, endWeek: 4 },
        { title: 'חזרה', startWeek: 5, endWeek: 5 },
    ]);
    assert.deepEqual(d.assignments.map(a => [a.title, a.date, a.points, a.mandatory]), [
        ['ממ"ן 11', '2027-03-28', 5, true], ['ממ"ח 01', '2027-04-04', 3, false], ['ממ"ן 12', '2027-04-12', 7, false],
    ]);
    assert.equal(d.minRequiredPoints, 12);
    assert.equal(d.meetings.length, 0);
    assert.deepEqual(d.meetingWeeks.map(w => w.week), [1, 3, 5]);
    assert.ok(d.notes.some(n => n.startsWith('ממ"ן 12: בטבלה')), 'a conflicting date is reported');
});

test('meeting weeks × study group = dated meetings; holidays are left out', () => {
    const booklet = B.parseBooklet({ text: TEXT, rows: ROWS });
    const row = (group, days, hours, style) => `<tr CourseID='20594' x>${['', '', '20594', 'מערכות הפעלה', '780', 'הנחיה מקוונת', group, style, '', days, hours].map(c => `<td>${c}</td>`).join('')}</tr>`;
    const page = row('01', 'ג', '21:00-18:00', 'רגילה') + row('40', 'ו', '11:00-08:00', 'מוגברת');
    const catalog = L.openuDraft('<h1 id="course_title">20594 מערכות הפעלה</h1>', '20594', null, [], page);
    assert.deepEqual(L.groupChoices(catalog), [], 'no hours to choose before there is a booklet');
    const d = B.mergeBooklet(booklet, catalog);
    const [{ options }] = L.groupChoices(d);
    assert.deepEqual([options.length, options[1].extra], [2, true]);
    const c = L.draftToCourse(d, [options[0].id], null);
    assert.deepEqual(c.meetings.map(m => [m.title, m.date, m.time, m.endTime]), [
        ['מפגש 1', '2027-03-09', '18:00', '21:00'], ['מפגש 2', '2027-03-23', '18:00', '21:00'], ['מפגש 3', '2027-04-06', '18:00', '21:00'],
    ]);
    assert.equal(c.instructor, '');
    const passover = L.groupMeetings([{ week: 7, start: '2027-04-18' }], { slots: [{ day: 4, time: '18:00' }] });
    assert.deepEqual([passover.dates.length, passover.skipped[0].date], [0, '2027-04-22']);
    // A semester that opens on a Tuesday has no Sunday meeting in its first week.
    assert.equal(L.groupMeetings([{ week: 1, start: '2026-10-20' }], { slots: [{ day: 0, time: '18:00' }] }).dates.length, 0);
});

test('booklet: other column order, dates without a year, autumn semester crossing the year', () => {
    const rows = [
        ['יחידת הלימוד', 'שבוע לימוד', 'תאריכי השבוע', 'מועד אחרון להגשה', 'מפגשי הנחיה'],
        ['יחידה 1', '1', '25.10-30.10', '', '1'],
        ['יחידה 2', '2', '1.11-6.11', 'מטלת אופ"ל 01 8.11', ''],
        ['יחידה 3', '10', '27.12-1.1', '', ''],
        ['יחידה 4', '11', '3.1-8.1', 'ממ"ן 11 10.1', '2'],
    ];
    const d = B.parseBooklet({ text: 'האוניברסיטה הפתוחה\n(20277 / א2027)', rows });
    assert.equal(d.code, '20277');
    assert.deepEqual(d.semester, { startDate: '2026-10-25', endDate: '2027-01-08' });
    assert.deepEqual(d.units.map(u => [u.startWeek, u.endWeek]), [[1, 1], [2, 2], [10, 10], [11, 11]]);
    assert.deepEqual(d.assignments.map(a => [a.title, a.date]), [['מטלת אופ"ל 01', '2026-11-08'], ['ממ"ן 11', '2027-01-10']]);
});

test('booklet: other documents are left to the syllabus reader', () => {
    assert.equal(B.parseBooklet({ text: 'סילבוס: מבוא לסוציולוגיה. בחינה 1.2.2027. שבוע 1 מבוא, שבוע 2 מרקס' }), null);
    assert.equal(B.parseBooklet({ text: 'האוניברסיטה הפתוחה מציעה קורסים במתמטיקה' }), null);
});

test('PDF table: cells follow the drawn lines, right to left', () => {
    const at = (s, x, y, w = 20) => ({ str: s, transform: [10, 0, 0, 10, x, y], width: w, height: 10 });
    const h = y => ({ x0: 0, x1: 300, y0: y, y1: y + 0.5 });
    const v = x => ({ x0: x, x1: x + 0.5, y0: 0, y1: 100 });
    const rows = B.tableRows(
        [at('שבוע', 250, 85), at('נושא', 150, 85), at('1', 270, 45, 5), at('פרק', 170, 45), at('שני', 170, 25), at('5.4.2027', 20, 45, 40), at('הערה מתחת', 100, -30)],
        [h(100), h(80), h(0), v(0), v(100), v(200), v(300)],
    );
    assert.deepEqual(rows, [['שבוע', 'נושא', ''], ['1', 'פרק\nשני', '5.4.2027']]);
});

test('PDF font that lost a letter is repaired, and only then', () => {
    const word = 'אבגדהוחטילמספעצקרשתאבגדהוחטילמספעצקרשת '.repeat(30);
    assert.equal(S.letterRepair(`${word}${'\uf8ffקודות '.repeat(25)}`)('4 \uf8ffקודות'), '4 נקודות');
    assert.equal(S.letterRepair(`${word}נ ${'נקודות \uf0b7 '.repeat(25)}`)('\uf0b7 א'), '\uf0b7 א');
});

test('completing a course: real schedule replaces estimated topics, fills dates, keeps the rest', () => {
    const store = createStore({ storage: null, now: () => new Date('2027-03-01T10:00:00') });
    const actions = createActions(store);
    const course = {
        name: 'מערכות הפעלה', code: '20594', institution: 'openu', units: [{ title: 'משוער', startWeek: 1, endWeek: 9 }],
        assignments: [{ title: 'ממ״ן 11 (תכנות)', date: '' }, { title: 'שלי', date: '2027-04-01' }], meetings: [{ title: 'מפגש 1', date: '2027-03-09', time: '18:00' }],
    };
    const { ids: [courseId] } = actions.importCourses({ schemaVersion: 3, courses: [course] });
    const booklet = L.draftToCourse(B.parseBooklet({ text: TEXT, rows: ROWS }), [], { startDate: '2026-10-25', endDate: '2027-01-31' });
    const { completed } = actions.importCourses({ schemaVersion: 3, courses: [] }, { updates: [{ courseId, course: booklet, replaceUnits: true }] });
    assert.equal(completed, 1);
    const c = store.state.courses[0];
    assert.deepEqual([c.units.length, c.units[0].title, c.semesterStart, c.minRequiredPoints], [4, 'פרק 1 – מבוא', '2027-03-07', 12]);
    assert.equal(c.meetings.length, 1);
    const first = c.assignments.find(a => a.title.includes('11'));
    assert.deepEqual([first.title, first.date, first.points], ['ממ״ן 11 (תכנות)', '2027-03-28', 5]);
    assert.equal(c.assignments.length, 4);
});

test('long documents keep the lines with dates and assignments', () => {
    const filler = 'שאלה ארוכה על אלגוריתמים ומבני נתונים שאין בה שום מועד\n'.repeat(1500);
    const text = `כותרת הקורס\n${filler}ממ"ן 14 מועד אחרון להגשה 5.6.2027\n${filler}`;
    const out = S.condense(text);
    assert.ok(out.length <= S.MAX_SYLLABUS_CHARS && out.startsWith('כותרת הקורס') && out.includes('5.6.2027'));
});

// ------------------------------------------------------------------ schedules without a booklet

// The layout of "לוח זמנים ופעילויות": unit numbers only, the heading split over two rows and repeated.
const SCHEDULE_HEAD = [['', '', '', '', 'תאריך אחרון למשלוח'], ['שבוע\nהלימוד', 'תאריכי שבוע הלימוד', 'יחידת הלימוד\nהמומלצת', 'מפגשי ההנחיה*', 'הממ"ן\n(למנחה)']];
const SCHEDULE = [
    ...SCHEDULE_HEAD,
    ['1', '30.10.2026-25.10.2026', '1', '', ''],
    ['2', '06.11.2026-01.11.2026', '1', '1', ''],
    ['3', '13.11.2026-08.11.2026', '2,1', '', 'ממ"ן 01\n08.11.2026'],
    ...SCHEDULE_HEAD,
    ['4', '20.11.2026-15.11.2026\n)ב-ו חנוכה(', '2', '2', ''],
    ['5', '27.11.2026-22.11.2026', '4', '', 'ממ"ן 02\n22.11.2026'],
    ['מועדי בחינות הגמר יפורסמו בנפרד'],
];
const brief = d => ({ units: d.units.map(u => [u.title, u.startWeek, u.endWeek]), due: d.assignments.map(a => [a.title, a.date]) });

test('schedule file: unit numbers become one entry each, named by the catalog when they match', () => {
    const d = B.parseBooklet({ text: 'לוח זמנים ופעילויות (20604 /2027א)\nהממ"ן', rows: SCHEDULE });
    assert.equal(d.code, '20604');
    assert.deepEqual(d.term, { year: 2027, term: 'a' });
    assert.equal(d.scheduleOnly, true);
    assert.deepEqual(brief(d), {
        units: [['יחידה 1', 1, 3], ['יחידה 2', 3, 4], ['יחידה 4', 5, 5]],
        due: [['ממ"ן 01', '2026-11-08'], ['ממ"ן 02', '2026-11-22']],
    });
    assert.deepEqual(d.meetingWeeks.map(m => m.week), [2, 4]);
    const catalog = topics => ({ name: 'מודלים', credits: 4, links: [], groups: [], units: topics.map(title => ({ title, startWeek: 1, endWeek: 1 })) });
    assert.deepEqual(B.mergeBooklet(d, catalog(['אוטומטים', 'דקדוקים', 'כריעות'])).units.map(u => u.title), ['יחידה 1 · אוטומטים', 'יחידה 2 · דקדוקים', 'יחידה 4 · כריעות']);
    assert.deepEqual(B.mergeBooklet(d, catalog(['אוטומטים', 'דקדוקים'])).units.map(u => u.title), ['יחידה 1', 'יחידה 2', 'יחידה 4']);
});

test('schedule table: start dates only, a number under a ממ"ן column, no heading row', () => {
    const d = B.parseBooklet({ text: 'לוח זמנים 2025א ממ"ן', rows: [
        ['שבוע', 'תאריך התחלה', 'נושא', 'ממ"ן', 'תאריך הגשה'],
        ['1', '3.11', 'מבוא', '', ''], ['2', '10.11', 'שפות', '11', '24.11'], ['3', '17.11', 'דקדוקים', '', ''], ['4', '24.11', 'מכונות', '12', '5.1'],
    ] });
    assert.deepEqual(brief(d), { units: [['מבוא', 1, 1], ['שפות', 2, 2], ['דקדוקים', 3, 3], ['מכונות', 4, 4]], due: [['ממ"ן 11', '2024-11-24'], ['ממ"ן 12', '2025-01-05']] });
    assert.equal(d.semester.endDate, '2025-01-05'); // the last deadline is after the last listed week
    assert.equal(B.bookletIsOld(d, '2024-12-20'), false);

    const bare = B.parseBooklet({ text: '', rows: [1, 2, 3, 4].map(n => [`שבוע ${n}`, `${n * 7}.3.2027`, `נושא ${n} בקורס`, n === 3 ? 'ממ"ן 11 28.3.2027' : '']) }, { openu: true });
    assert.deepEqual(brief(bare).due, [['ממ"ן 11', '2027-03-28']]);
    assert.equal(bare.units.length, 4);
});

test('forum message: a line per week, deadlines in words, dates without a year', () => {
    const d = B.parseBooklet({ text: `שלום לכולם, להלן לוח הזמנים בקורס 20604 לסמסטר 2025א:
שבוע 1 (3.11-8.11): פרק 1 - אוטומטים סופיים
שבוע 2 (10-15.11): פרק 1, סעיפים 1.2-1.4
שבוע 3 (17.11-22.11): פרק 2 - דקדוקים. הגשת ממ"ן 11 עד 24.11
שבוע 4 (24.11-29.11): פרק 3, מפגש
ממ"ן 12 - להגשה עד 8.12.24 (משקל 4 נקודות)
ממ"ן 13 להגשה עד יום ראשון, 5 בינואר
בחינה: מועד א' 5.2.2025, מועד ב' 12.3.2025` });
    assert.equal(d.code, '20604');
    assert.deepEqual(brief(d), {
        units: [['פרק 1 - אוטומטים סופיים', 1, 1], ['פרק 1, סעיפים 1.2-1.4', 2, 2], ['פרק 2 - דקדוקים', 3, 3], ['פרק 3', 4, 4]],
        due: [['ממ"ן 11', '2024-11-24'], ['ממ"ן 12', '2024-12-08'], ['ממ"ן 13', '2025-01-05']],
    });
    assert.equal(d.assignments[1].points, 4);
    assert.deepEqual(d.meetingWeeks.map(m => m.week), [4]);
    assert.deepEqual(d.exams.map(e => [e.moed, e.date]), [['א', '2025-02-05'], ['ב', '2025-03-12']]);
});

test('forum message: deadlines only, and the year comes from the course being completed', () => {
    const d = B.parseBooklet({ text: 'היי, המועדים:\nממ"ן 11 - 24/11\nממ"ן 12 - 8/12\nממ"ן 13 - 5/1\nבהצלחה!' }, { openu: true, near: '2026-10-25' });
    assert.deepEqual(brief(d).due, [['ממ"ן 11', '2026-11-24'], ['ממ"ן 12', '2026-12-08'], ['ממ"ן 13', '2027-01-05']]);
    const merged = B.mergeBooklet(d, { name: 'x', links: [], units: [{ title: 'נושא', startWeek: 1, endWeek: 1 }] });
    assert.equal(merged.estimatedUnits, true);
    // One postponed deadline is enough when the student is completing an Open University course.
    const one = { text: 'ההגשה של ממ"ן 12 נדחתה ל-15.12.2026.' };
    assert.deepEqual(brief(B.parseBooklet(one, { openu: true })).due, [['ממ"ן 12', '2026-12-15']]);
    assert.equal(B.parseBooklet(one), null);
});

test('a schedule that states its own meeting hours needs no study group', () => {
    const d = B.parseBooklet({ text: `שבוע 1 (3.11.2024-8.11.2024): מבוא
שבוע 2 (10.11.2024-15.11.2024): שפות
מפגש 1: 5.11.2024 בשעה 18:00-21:00
ממ"ן 11 עד 24.11.2024
ממ"ן 12 עד 8.12.2024` });
    assert.equal(L.needsGroup(d), false);
    const c = L.draftToCourse(d, [], { startDate: '2024-11-03', endDate: '2025-01-31' });
    assert.deepEqual(c.meetings.map(m => [m.date, m.time, m.endTime]), [['2024-11-05', '18:00', '21:00']]);
});

test('syllabi of other universities are not taken for Open University schedules', () => {
    const weeks = Array.from({ length: 6 }, (_, i) => `שבוע ${i + 1}: נושא מספר ${i + 1} בקורס`).join('\n');
    const intro = 'האוניברסיטה העברית בירושלים\nסילבוס: אלגברה לינארית 80134\n'.padEnd(450, 'תיאור הקורס ומטרותיו ');
    assert.equal(B.parseBooklet({ text: `${intro}\n${weeks}\nספר: אלגברה לינארית, האוניברסיטה הפתוחה\nמטלה 1 12.4.2027\nמטלה 2 19.4.2027` }), null);
    assert.equal(B.parseBooklet({ text: `${intro}\n${weeks}\nפרויקט מממן ומחקר במחשבים\nמטלה 1 12.4.2027\nמטלה 2 19.4.2027` }), null);
});

test('completing a course reports a different deadline instead of changing it', () => {
    const course = { units: [], meetings: [], exams: [], links: [], assignments: [{ id: 'a', title: 'ממ"ן 11', date: '2026-11-24', points: 5 }] };
    const add = L.courseAdditions(course, { assignments: [{ title: 'ממ"ן 11', date: '2026-12-01' }] });
    assert.deepEqual([add.moved, add.filled, add.assignments], [[{ id: 'a', title: 'ממ"ן 11', from: '2026-11-24', to: '2026-12-01' }], [], []]);
});
