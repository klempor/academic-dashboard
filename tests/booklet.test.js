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
