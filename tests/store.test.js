// Store + actions + catalog helpers (no DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStore } from '../js/store.js';
import { createActions } from '../js/actions.js';
import { toAppCourse, findUpdates, searchCatalog } from '../js/services/catalog.js';
import { computeWeeklyPlan, courseSummary } from '../js/core/planner.js';
import { runningSemester, currentSemesterOf, buildWeeks, weekNumberAt } from '../js/core/semester.js';
import { normalizeState } from '../js/core/schema.js';

const NOW = new Date('2026-12-20T10:00:00');

function memoryStorage(initial = {}) {
    const mem = new Map(Object.entries(initial));
    return { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), mem };
}

function fresh(initial) {
    const store = createStore({ storage: memoryStorage(initial), now: () => NOW, win: null });
    store.load();
    return { store, actions: createActions(store) };
}

const COURSE = {
    name: 'מבחן', code: '1',
    units: [{ title: 'u1', startWeek: 1, endWeek: 2 }, { title: 'u2', startWeek: 8, endWeek: 9 }, { title: 'u3', startWeek: 12, endWeek: 12 }],
    meetings: [{ title: 'm1', date: '2026-10-20' }, { title: 'm2', date: '2026-12-25' }],
    assignments: [{ title: 'a1', date: '2026-11-01', points: 5 }, { title: 'a2', date: '2026-12-22', points: 5 }],
};

test('v2 migration keeps progress and the legacy key', () => {
    const legacy = JSON.stringify({ theme: 'emerald_mint', courses: [{ id: 'c1', name: 'x', units: [{ id: 'u1', title: 'a', startWeek: 1, endWeek: 1, completed: true }] }] });
    const storage = memoryStorage({ academic_dashboard_state_v2: legacy });
    const store = createStore({ storage, now: () => NOW, win: null });
    store.load();
    assert.equal(store.migratedFromV2, true);
    assert.equal(store.state.settings.accent, 'green');
    assert.equal(store.state.progress.c1.u1.done, true);
    assert.equal(storage.mem.get('academic_dashboard_state_v2'), legacy);
    assert.ok(store.listSnapshots().length >= 1);
});

test('addCoursesFrom with pastDone marks only what is behind us', () => {
    const { store, actions } = fresh();
    actions.setSemester({ startDate: '2026-10-25', endDate: '2027-01-31' });
    const added = actions.addCoursesFrom({ schemaVersion: 3, courses: [{ ...COURSE, id: 'x' }] }, { pastDone: '2026-12-20' });
    assert.equal(added, 1);
    const c = store.state.courses[0];
    const done = id => !!store.state.progress[c.id]?.[id]?.done;
    const byTitle = t => [...c.units, ...c.meetings, ...c.assignments].find(i => i.title === t).id;
    // Week 9 on 2026-12-20: u1 (ended week 2) is past; u2 (ends week 9) and u3 are not.
    assert.deepEqual(['u1', 'u2', 'u3', 'm1', 'm2', 'a1', 'a2'].map(t => done(byTitle(t))), [true, false, false, true, false, true, false]);
    const plan = computeWeeklyPlan(store.state, NOW);
    assert.equal(plan.counts.overdue, 0);
    // One undo removes the course and the marks together.
    store.undo();
    assert.equal(store.state.courses.length, 0);
});

test('markPastDone is one undoable step', () => {
    const { store, actions } = fresh();
    actions.setSemester({ startDate: '2026-10-25', endDate: '2027-01-31' });
    const id = actions.addCourse(COURSE);
    const n = actions.markPastDone([id], '2026-12-20');
    assert.equal(n, 3);
    assert.equal(actions.markPastDone([id], '2026-12-20'), 0);
    store.undo();
    store.undo();
    assert.equal(Object.values(store.state.progress[id] || {}).filter(p => p.done).length, 0);
});

test('addItems creates weekly meetings with unique ids', () => {
    const { store, actions } = fresh();
    const id = actions.addCourse({ name: 'x' });
    actions.addItems(id, 'meetings', [0, 1, 2].map(i => ({ title: `h${i}`, date: `2026-12-${21 + i * 7 > 31 ? '31' : 21 + i * 7}` })));
    const m = store.state.courses[0].meetings;
    assert.equal(m.length, 3);
    assert.equal(new Set(m.map(x => x.id)).size, 3);
});

test('catalog: toAppCourse strips progress and anchors the semester', () => {
    const index = JSON.parse(readFileSync('courses/index.json', 'utf8'));
    const entry = index.courses.find(c => c.institution === 'huji');
    const raw = { name: 'x', units: [{ title: 'u', startWeek: 1, endWeek: 1, completed: true }], meetings: [], assignments: [{ title: 'a', date: '2026-11-01', completed: true, grade: 90 }], exams: [] };
    const c = toAppCourse(raw, entry, index, '2026-10-25');
    assert.equal(c.id, entry.id);
    assert.equal(c.semesterStart, '2026-10-11');
    assert.equal(c.units[0].completed, undefined);
    assert.equal(c.assignments[0].grade, undefined);
    assert.deepEqual(c.source, { catalogId: entry.id, hash: entry.hash, path: entry.path });
    assert.equal(toAppCourse(raw, entry, index, '2026-10-11').semesterStart, undefined);
});

test('catalog: findUpdates and search', () => {
    const index = JSON.parse(readFileSync('courses/index.json', 'utf8'));
    const e = index.courses[0];
    const state = { courses: [{ id: 'a', source: { catalogId: e.id, hash: 'old' } }, { id: 'b', source: { catalogId: e.id, hash: e.hash } }, { id: 'c' }] };
    assert.deepEqual(findUpdates(state, index).map(u => u.course.id), ['a']);
    assert.ok(searchCatalog(index, { query: 'כימיה' }).length >= 2);
    assert.ok(searchCatalog(index, { query: '20277' }).length === 1);
    assert.equal(searchCatalog(index, { institution: 'openu' }).every(c => c.institution === 'openu'), true);
    for (const p of index.programs) for (const id of p.courses) assert.ok(index.courses.some(c => c.id === id), id);
});

test('every course gets an emoji', async () => {
    const { guessEmoji, courseEmoji } = await import('../js/core/emoji.js');
    assert.equal(guessEmoji('עקרונות הכימיה'), '🧪');
    assert.equal(guessEmoji('חדו"א א\' (תזונה)'), '📐');
    assert.equal(guessEmoji('מבוא לפסיכולוגיה'), '🧠');
    assert.equal(guessEmoji('מערכות בסיסי נתונים'), '🗄️');
    assert.equal(guessEmoji('מבוא לבינה מלאכותית'), '🤖');
    const wanted = {
        'מודלים חישוביים': '⚙️', 'מערכות הפעלה': '⚙️', 'אלגברה לינארית 1': '🔢', 'מתמטיקה בדידה': '🧮', 'תורת הקבוצות': '🧮', 'חשבון אינפיניטסימלי 2': '📐',
        'לוגיקה למדעי המחשב': '🧮', 'מבוא למדעי המחשב ושפת Java': '💻', 'הסתברות ומבוא לסטטיסטיקה למדעי המחשב': '🎲', 'פיסיקה למדעי החקלאות והתזונה': '⚛️',
        'אנטומיה לתלמידי רפואת שיניים': '🦴', 'מבוא למשפט': '⚖️', 'יסודות המימון': '📈', 'תולדות ימי הביניים': '🏛️', 'מבוא למחשבת ישראל': '🧭',
        'עיצוב מידע מורכב': '🎨', 'אמריקה הלטינית במאה ה-20': '🌍', 'אנגלית מתקדמים ב - פיזיותרפיה': '🗣️', 'Introduction to Machine Learning': '🤖', 'Smart collaboration': guessEmoji('Smart collaboration'),
    };
    for (const [name, emoji] of Object.entries(wanted)) assert.equal(guessEmoji(name), emoji, name);
    // A name that says nothing: the study units decide, then the kind of course.
    assert.equal(courseEmoji({ name: 'קורס 12345', units: [{ title: 'מבוא' }, { title: 'חומצות ובסיסים בכימיה' }, { title: 'כימיה אורגנית' }] }), '🧪');
    assert.equal(guessEmoji('סמינר מחלקתי'), '🔎');
    assert.equal(guessEmoji('קורס כלשהו'), guessEmoji('קורס כלשהו'));
    assert.ok(guessEmoji('קורס כלשהו'));
    assert.equal(courseEmoji({ name: 'כימיה', emoji: '🦄' }), '🦄');
    const { firstEmoji } = await import('../js/core/emoji.js');
    assert.deepEqual(['אבג 🦔🐙', '🇮🇱', '👩🏽‍💻!', '👨‍👩‍👧‍👦', '7', 'abc', ''].map(firstEmoji), ['🦔', '🇮🇱', '👩🏽‍💻', '👨‍👩‍👧‍👦', '', '', '']);
    const app = fresh();
    const id = app.actions.addCourse({ name: 'כימיה', emoji: '👨‍👩‍👧‍👦' });
    assert.equal(app.store.state.courses.find(c => c.id === id).emoji, '👨‍👩‍👧‍👦'); // kept whole
    app.actions.updateCourse(id, { emoji: '' });
    assert.equal(courseEmoji(app.store.state.courses.find(c => c.id === id)), '🧪');
    const plan = computeWeeklyPlan({ ...fresh().store.state, courses: [] }, NOW);
    assert.equal(plan.items.length, 0);
});

test('celebrations setting survives normalization', () => {
    const { store, actions } = fresh();
    assert.equal(store.state.settings.celebrations, true);
    actions.setSettings({ celebrations: false });
    const again = createStore({ storage: memoryStorage({ academic_dashboard_v3: JSON.stringify(store.state) }), now: () => NOW, win: null });
    again.load();
    assert.equal(again.state.settings.celebrations, false);
});

test('streak counts consecutive active days', async () => {
    const { computeStreak } = await import('../js/core/streak.js');
    const at = d => new Date(`${d}T12:00:00`).toISOString();
    const state = { progress: { c: { a: { done: true, at: at('2026-12-18') }, b: { done: true, at: at('2026-12-19') }, x: { done: false, at: at('2026-12-17') } } }, tasks: [{ done: true, updatedAt: at('2026-12-16') }] };
    assert.deepEqual(computeStreak(state, NOW), { days: 2, activeToday: false });
    state.progress.c.d = { done: true, at: at('2026-12-20') };
    assert.deepEqual(computeStreak(state, NOW), { days: 3, activeToday: true });
    assert.deepEqual(computeStreak({ progress: {}, tasks: [] }, NOW), { days: 0, activeToday: false });
});

test('a fresh device never overrides the real semester when syncing', async () => {
    const { mergeStates } = await import('../js/core/merge.js');
    const { createEmptyState } = await import('../js/core/schema.js');
    const real = createEmptyState(new Date('2026-11-01T10:00:00Z'));
    real.semester = { startDate: '2026-11-10', endDate: '2027-01-22', name: 'סמסטר א׳', institution: 'huji', updatedAt: '2026-11-01T10:00:00.000Z' };
    real.settings = { ...real.settings, accent: 'pink', updatedAt: '2026-11-01T10:00:00.000Z' };
    const fresh = createEmptyState(new Date('2026-12-20T10:00:00Z')); // created later, never edited
    const merged = mergeStates(fresh, real);
    assert.equal(merged.semester.startDate, '2026-11-10');
    assert.equal(merged.settings.accent, 'pink');
    assert.equal(mergeStates(real, fresh).semester.name, 'סמסטר א׳');
});

const SEM_A = { startDate: '2026-10-25', endDate: '2027-01-31', name: 'א' }, SEM_B = { startDate: '2027-03-07', endDate: '2027-06-25', name: 'ב' };
const INDEX = { institutions: [{ id: 'huji', semesters: [{ id: 'a', startDate: '2026-10-11', endDate: '2027-01-22' }] }, { id: 'openu', semesters: [{ id: 'a', ...SEM_A }, { id: 'b', ...SEM_B }] }], courses: [{ code: '20425', institution: 'openu' }] };
const PROB = { name: 'הסתברות', code: '20425', units: [{ title: 'קומבינטוריקה', startWeek: 1, endWeek: 1 }, { title: 'פרק 6', startWeek: 8, endWeek: 9 }], meetings: [{ title: 'm', date: '2026-11-04' }, { title: 'm2', date: '2027-01-27' }], assignments: [{ title: 'a', date: '2026-11-15' }] };

test('moving the app to another semester leaves running courses in theirs', () => {
    const { store, actions } = fresh();
    actions.setSemester(SEM_A);
    const id = actions.addCourse(PROB), bare = actions.addCourse({ name: 'בלי תאריכים', units: [{ title: 'u', startWeek: 1, endWeek: 1 }] });
    const get = x => store.state.courses.find(c => c.id === x);
    actions.setSemester({ ...SEM_A, startDate: '2026-10-18' }); // a correction: the course follows
    assert.ok(!get(id).semesterStart);
    actions.setSemester(SEM_A);
    actions.importCourses({ courses: [{ id: 'next', name: 'קורס ב', meetings: [{ title: 'm', date: '2027-03-10' }] }] }, { semester: SEM_B });
    assert.equal(get(id).semesterStart, SEM_A.startDate);
    assert.ok(!get(bare).semesterStart); // nothing ties it to the old semester
    actions.setSemester(SEM_A); // and back
    assert.equal(get('next').semesterStart, SEM_B.startDate);
    assert.equal(get(id).semesterStart, SEM_A.startDate);
    // A shared semester that isn't adopted keeps its own week 1.
    actions.addCoursesFrom({ schemaVersion: 3, semester: SEM_B, courses: [{ id: 'shared', name: 'משותף' }] });
    assert.equal(get('shared').semesterStart, SEM_B.startDate);
});

test('a course already dragged into a later semester gets its week 1 back', () => {
    const { store, actions } = fresh();
    actions.setSemester(SEM_B);
    const id = actions.addCourse(PROB);
    const sum = () => courseSummary(store.state.courses.find(c => c.id === id), store.state, NOW);
    actions.addCourse({ name: 'קורס ב', code: '1', meetings: [{ title: 'm', date: '2027-03-10' }, { title: 'm', date: '2027-03-17' }] });
    assert.ok(sum().pace.weekNum < 1);
    assert.equal(sum().studyNow.state, 'before');
    assert.equal(runningSemester(store.state, INDEX, '2026-12-20'), null);
    assert.deepEqual(actions.restoreCourseStarts(INDEX).map(c => c.start), [SEM_A.startDate]);
    assert.equal(sum().pace.weekNum, 9);
    assert.equal(sum().studyNow.state, 'late');
    assert.equal(sum().studyNow.courseUnit.title, 'פרק 6');
    assert.deepEqual(actions.restoreCourseStarts(INDEX), []); // once
    assert.equal(runningSemester(store.state, INDEX, '2026-12-20').startDate, SEM_A.startDate);
    actions.setSemester(SEM_A);
    assert.equal(runningSemester(store.state, INDEX, '2026-12-20'), null);
});

test('what to study now follows the place next to the syllabus', () => {
    const { store, actions } = fresh();
    actions.setSemester(SEM_A); // NOW is week 9
    const id = actions.addCourse({ name: 'x', units: [['א', 1, 5], ['ב', 6, 7], ['ג', 8, 9], ['ד', 10, 11]].map(([title, startWeek, endWeek]) => ({ title, startWeek, endWeek })) });
    const course = () => store.state.courses.find(c => c.id === id);
    const now = () => { const n = courseSummary(course(), store.state, NOW).studyNow; return [n.state, n.unit?.title, n.courseUnit?.title, n.late]; };
    const seen = [now()];
    for (const u of course().units) { actions.setDone(id, u.id, true); seen.push(now()); }
    assert.deepEqual(seen, [['late', 'א', 'ג', 2], ['late', 'ב', 'ג', 1], ['track', 'ג', undefined, 0], ['ahead', 'ד', 'ג', 0], ['done', undefined, undefined, 0]]);
});

// ------------------------------------------------------------------ the student's institution

const REAL = JSON.parse(readFileSync(new URL('../courses/index.json', import.meta.url), 'utf8'));

test('every institution has its official calendar', () => {
    assert.deepEqual(REAL.institutions.map(i => i.id).sort(), ['bgu', 'biu', 'haifa', 'huji', 'openu', 'tau', 'technion']);
    for (const i of REAL.institutions) {
        assert.deepEqual(i.semesters.map(s => s.id), ['2027a', '2027b'], i.id);
        for (const s of i.semesters) assert.ok(s.startDate < s.endDate && s.name, `${i.id} ${s.id}`);
        assert.equal(currentSemesterOf(i, '2027-01-02').id, '2027a', i.id);
        assert.equal(currentSemesterOf(i, '2027-03-05').id, '2027b', i.id);
    }
});

test('dates taken from a lab that opens mid-semester are corrected to the calendar', () => {
    const { store, actions } = fresh();
    actions.setSemester({ startDate: '2026-11-08', endDate: '2027-01-13', name: 'סמסטר א׳ תשפ״ז', institution: 'huji' });
    const unit = [{ title: 'u', startWeek: 1, endWeek: 1 }];
    const lab = actions.addCourse({ name: 'מעבדה', units: unit, institution: 'huji', meetings: [{ title: 'm', date: '2026-11-10' }] });
    const chem = actions.addCourse({ name: 'כימיה', units: unit, institution: 'huji', semesterStart: '2026-10-11', meetings: [{ title: 'm', date: '2026-10-13' }] });
    const get = id => store.state.courses.find(c => c.id === id);
    assert.equal(actions.alignSemester(REAL).to.startDate, '2026-10-11');
    assert.equal(store.state.semester.endDate, '2027-01-15');
    assert.equal(get(lab).semesterStart, '2026-11-08'); // its own week 1 is where it was
    assert.equal(get(chem).semesterStart, '2026-10-11');
    assert.equal(actions.alignSemester(REAL), null);
    // Dates the student typed stay, also after the state is saved and read again.
    actions.setSemester({ startDate: '2026-10-20', endDate: '2027-01-20', custom: true });
    assert.equal(actions.alignSemester(REAL), null);
    assert.equal(normalizeState(store.state).semester.custom, true);
    actions.setSemester({ ...SEM_A, institution: 'openu' });
    assert.ok(!normalizeState(store.state).semester.custom);
});

test('without a chosen institution, the one all courses come from counts', () => {
    const { store, actions } = fresh();
    actions.addCourse({ name: 'כימיה', institution: 'huji', semesterStart: '2026-10-11' });
    actions.alignSemester(REAL);
    assert.equal(store.state.semester.startDate, '2026-10-11');
    const two = fresh();
    two.actions.addCourse({ name: 'א', institution: 'huji' });
    two.actions.addCourse({ name: 'ב', institution: 'openu' });
    assert.equal(two.actions.alignSemester(REAL), null);
});

test('study weeks run Sunday to Saturday, also when the semester opens mid-week', () => {
    const weeks = buildWeeks('2026-10-28', '2027-02-02'); // the Technion opens on a Wednesday
    assert.deepEqual([weeks[0].start, weeks[0].end, weeks[1].start, weeks.length], ['2026-10-25', '2026-10-31', '2026-11-01', 15]);
    assert.equal(weekNumberAt('2026-11-01', '2026-10-28'), 2);
});
