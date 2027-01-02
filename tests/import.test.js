// Course import: university lookups (on trimmed real responses) and syllabus reading.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../js/core/lookup.js';
import * as S from '../js/core/syllabus.js';
import { normalizeCourse } from '../js/core/schema.js';
import { createStore } from '../js/store.js';
import { createActions } from '../js/actions.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/universities.json', import.meta.url), 'utf8'));
const APP = { startDate: '2026-10-11', endDate: '2027-01-22' };
const build = (draft, codes, app = APP) => normalizeCourse(L.draftToCourse(draft, draft.groups.filter(g => codes.includes(g.code)).map(g => g.id), app)).course;

test('Hebrew University: chosen groups become dated meetings, exams and weekly units', () => {
    const d = L.hujiDraft(fx.huji, { year: 2027, term: 'a' });
    assert.deepEqual(L.groupChoices(d).map(g => [g.label, g.options.length]), [['שיעור', 1], ['תרגיל', 2]]);
    const c = build(d, ['1-01', '2-01']);
    assert.equal(c.code, '71074');
    assert.equal(c.credits, 7);
    assert.equal(c.grading.examWeight, 70);
    assert.equal(c.meetings.length, 38);
    assert.deepEqual([c.meetings[0].date, c.meetings[0].time, c.meetings[0].endTime, c.meetings[0].type], ['2026-10-11', '11:15', '13:00', 'lecture']);
    assert.ok(c.meetings.some(m => m.type === 'tutorial' && m.title === 'תרגיל 1'));
    assert.deepEqual(c.exams.map(e => [e.date, e.moed]), [['2026-11-27', undefined], ['2027-01-28', 'א'], ['2027-02-18', 'ב']]);
    assert.deepEqual(c.units.map(u => [u.startWeek, u.endWeek]).slice(4, 8), [[5, 5], [6, 7], [8, 9], [10, 10]]);
    assert.equal(L.hujiDraft({ course: [] }, { year: 2027, term: 'a' }), null);
});

test('Hebrew University degree: mandatory courses by year, only this semester', () => {
    const years = L.hujiDegree(fx.hujiDegree, 'a');
    const first = years.find(y => y.year === 1 && y.mandatory);
    assert.ok(first.courses.some(c => c.code === '71074'));
    assert.ok(!first.courses.some(c => c.period === 2));
    assert.ok(L.hujiDegree(fx.hujiDegree, 'b').every(y => y.courses.every(c => c.period !== 1)));
});

test('Tel Aviv: search, weekly slots expand over the semester', () => {
    const sem = { startDate: '2026-10-18', endDate: '2027-01-18' };
    assert.equal(L.tauSearch(fx.tau, '0366-1111')[0].code, '03661111');
    assert.equal(L.tauSearch(fx.tau, 'לינארית')[0].code, '03661111');
    const d = L.tauDraft(fx.tau, '3661111', sem);
    const c = build(d, ['01']);
    assert.equal(c.meetings[0].date, '2026-10-19');
    assert.ok(c.meetings.every(m => m.date <= sem.endDate));
    assert.equal(c.semesterStart, '2026-10-18');
    assert.equal(c.exams.length, 2);
});

test('Technion: groups deduplicated, teaching ends before exams', () => {
    const sem = L.technionTeaching(fx.technion, { startDate: '2026-10-28', endDate: '2027-03-23' });
    assert.ok(sem.endDate <= '2027-02-04' && sem.endDate > '2027-01-01', sem.endDate);
    const d = L.technionDraft(fx.technion, '140003', sem);
    const choices = L.groupChoices(d);
    assert.equal(choices[0].label, 'הרצאה');
    assert.equal(choices[0].options.length, new Set(choices[0].options.map(o => o.code)).size);
    assert.equal(d.exams[0].date, '2027-02-05');
    assert.ok(d.units.length > 5);
});

test('Open University: both page layouts, reversed hours, no invented dates', () => {
    const d = L.openuDraft(fx.openu.oldPage, '20425', null);
    assert.equal(d.name, 'הסתברות ומבוא לסטטיסטיקה למדעי המחשב');
    assert.equal(d.credits, 5);
    assert.equal(d.units.length, 9);
    assert.equal(d.units[0].title, 'קומבינטוריקה');
    // The catalog has no schedule, and study-group hours are not dates: nothing is invented.
    assert.equal(d.needsBooklet, true);
    assert.deepEqual([d.groups.length, d.assignments.length, L.draftToCourse(d, [], APP).meetings.length], [0, 0, 0]);
    assert.equal(L.openuResults(fx.openu.rows)[0].code, '20425');
    const n = L.openuDraft(fx.openu.newPage, '20474', null);
    assert.equal(n.name, 'חשבון אינפיניטסימלי 1');
    assert.equal(n.credits, 7);
    assert.equal(n.units.length, 8);
    assert.equal(L.openuDraft('<html></html>', '99999', null), null);
});

test('course numbers, semesters, holidays, Hebrew year', () => {
    assert.deepEqual(L.parseCodes('71074, 0366-1101\n65217'), ['71074', '03661101', '65217']);
    assert.deepEqual(L.parseCodes('קורס 71074'), []);
    assert.deepEqual(L.parseCodes('12.11.2026 2026'), []);
    assert.deepEqual(L.likelySemester('2026-12-26'), { year: 2027, term: 'a' });
    assert.deepEqual(L.likelySemester('2027-02-10'), { year: 2027, term: 'b' });
    assert.deepEqual(L.likelySemester('2027-08-10'), { year: 2028, term: 'a' });
    assert.ok(L.isHoliday('2027-04-22') && !L.isHoliday('2027-05-05'));
    assert.equal(L.hebrewYear(2027), 'תשפ״ז');
    assert.equal(L.hebrewYear(2030), 'תש״צ');
});

test('topics without week numbers are spread in order; prose is left alone', () => {
    const t = L.topicsToUnits('1. א ראשון\n2. ב שני\n3. ג שלישי\n4. ד רביעי', 12);
    assert.equal(t.exact, false);
    assert.deepEqual(t.units.map(u => [u.startWeek, u.endWeek]), [[1, 3], [4, 6], [7, 9], [10, 12]]);
    assert.equal(L.topicsToUnits('הקורס עוסק ביסודות התחום. נלמד גישות שונות ונדון בהן.').units.length, 0);
    assert.equal(L.spreadTopics(Array(20).fill('x'), 13).at(-1).endWeek, 13);
});

test('AI output: dates must appear in the document and belong to the semester', () => {
    const text = 'תרגיל 1 להגשה 1.11.2026, תרגיל 2 ב-22 בנובמבר. בוחן ישן 9/2/2024. מבחן 28.1.27';
    const raw = { courses: [{
        name: 'כימיה', code: '71074', examWeight: 170,
        units: [{ title: 'פתיחה' }, { title: '' }, { title: 'המשך', startWeek: 3, endWeek: 2 }],
        weekly: [{ type: 'lecture', day: 0, time: '11:15', endTime: '13:00' }, { type: 'lecture', day: 9, time: '11:15' }],
        assignments: [{ title: 'תרגיל 1', date: '2026-11-01' }, { title: 'תרגיל 2', date: '2026-11-22' }, { title: 'תרגיל 3', date: '2026-12-06' }],
        exams: [{ title: 'בוחן ישן', date: '2024-02-09' }, { title: 'מבחן', date: '2027-01-28', time: '9:00', moed: 'א' }],
        links: [{ title: 'x', url: 'javascript:alert(1)' }],
    }] };
    const [d] = S.draftsFromAI(raw, { sourceText: text, semester: APP });
    assert.deepEqual(d.assignments.map(a => a.date), ['2026-11-01', '2026-11-22', '']);
    assert.deepEqual(d.exams.map(e => [e.date, e.time]), [['2027-01-28', '09:00']]);
    assert.equal(d.examWeight, null);
    assert.equal(d.links.length, 0);
    assert.deepEqual(d.units.map(u => [u.startWeek, u.endWeek]), [[1, 1], [3, 3]]);
    assert.equal(d.groups.length, 1);
    assert.ok(d.notes.some(n => n.includes('תרגיל 3')) && d.notes.some(n => n.includes('בוחן ישן')));
    const c = normalizeCourse(L.draftToCourse(d, ['w0'], APP)).course;
    assert.equal(c.meetings[0].date, '2026-10-11');
    assert.equal(c.meetings.length, 15);
});

test('AI replies with fences, prose or a cut-off ending still parse', () => {
    assert.equal(S.extractJSON('בטח!\n```json\n{"courses":[{"name":"א"}]}\n```').courses[0].name, 'א');
    assert.deepEqual(S.extractJSON('{"courses":[{"name":"א","units":[{"title":"1"},{"title":"2"},{"tit').courses[0].units.length, 2);
    // Unescaped quotes in ממ"ן, as the model really writes them.
    const maman = S.extractJSON('{"courses":[{"name":"x","assignments":[{"title":"ממ"ן 11","date":""},{"title":"ד\\"ר"}]}]}');
    assert.deepEqual(S.draftsFromAI(maman)[0].assignments.map(a => a.title), ['ממ"ן 11', 'ד"ר']);
    assert.equal(S.extractJSON('no json'), null);
    assert.equal(S.classifyPaste('71074 65217'), 'codes');
    assert.equal(S.classifyPaste('{"courses":[]}'), 'json');
    assert.equal(S.classifyPaste('סילבוס {קורס}'), 'text');
});

test('PDF text: Hebrew lines with numbers come out in reading order', () => {
    const at = (str, x, width, y = 700) => ({ str, width, transform: [12, 0, 0, 12, x, y] });
    // Drawn left to right as: (71074) סילבוס
    assert.equal(S.pdfItemsToText([at('(', 100, 4), at('71074', 104, 30), at(')', 134, 4), at(' ', 138, 3), at('סילבוס', 141, 40)]), 'סילבוס (71074)');
    assert.equal(S.pdfItemsToText([at('.11', 100, 15), at(' ', 115, 3), at('אולם', 118, 25)]), 'אולם 11.');
    assert.equal(S.pdfItemsToText([at('Java', 100, 25), at(' ', 125, 3), at('Script', 128, 30), at(' ', 158, 3), at('מבוא ל', 161, 40)]), 'מבוא ל Java Script');
    assert.equal(S.pdfItemsToText([at('Plain English', 100, 80), at('line two', 100, 50, 680)]), 'Plain English\nline two');
});

test('importCourses: adds new courses and completes an existing one, in one undo step', () => {
    const mem = new Map();
    const store = createStore({ storage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) }, win: null });
    store.load();
    const actions = createActions(store);
    const id = actions.addCourse({ name: 'כימיה', code: '71074', assignments: [{ title: 'תרגיל 1', date: '2026-11-01' }] });
    const extra = { instructor: 'ד"ר כהן', units: [{ title: 'א', startWeek: 1 }], assignments: [{ title: 'תרגיל 1', date: '2026-11-02' }, { title: 'תרגיל 2', date: '2026-11-08' }], exams: [{ title: 'סופית', date: '2027-01-28', moed: 'א' }] };
    const r = actions.importCourses({ schemaVersion: 3, courses: [{ name: 'פיזיקה' }] }, { updates: [{ courseId: id, course: extra }], semester: { startDate: '2026-10-11' }, pastDone: '2026-12-26' });
    assert.equal(r.ids.length, 1);
    assert.equal(r.completed, 1);
    const c = store.state.courses.find(x => x.id === id);
    assert.equal(c.name, 'כימיה');
    assert.equal(c.instructor, 'ד"ר כהן');
    assert.deepEqual(c.assignments.map(a => a.date), ['2026-11-01', '2026-11-08']);
    assert.deepEqual(c.assignments.map(a => !!store.state.progress[id]?.[a.id]?.done), [false, true]); // only the new past item
    assert.equal(c.units.length, 1);
    assert.equal(store.state.semester.startDate, '2026-10-11');
    store.undo();
    assert.equal(store.state.courses.length, 1);
    assert.equal(store.state.courses[0].units.length, 0);
});

test('a course that opens late starts later in the semester instead of moving it', () => {
    const official = { startDate: '2026-08-30', endDate: '2027-01-15' };
    const plain = L.hujiDraft(fx.huji, { year: 2027, term: 'a' });
    const late = L.hujiDraft(fx.huji, { year: 2027, term: 'a' }, official);
    assert.deepEqual(late.semester, official);
    const by = Math.floor((new Date(plain.semester.startDate) - new Date(official.startDate)) / 6048e5);
    assert.ok(by > 0);
    assert.deepEqual(late.units.map(u => u.startWeek), plain.units.map(u => u.startWeek + by));
    assert.ok(late.notes.some(n => n.includes(`בשבוע ${by + 1}`)));
});
