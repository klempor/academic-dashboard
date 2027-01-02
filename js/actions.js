// Domain operations. UI code calls these; each is one undoable commit with a Hebrew label.

import { normalizeCourse, sortCourseItems, TRACKED, COLLECTIONS, normalizeState, COURSE_COLORS } from './core/schema.js';
import { mergeStates, applyCatalogUpdate } from './core/merge.js';
import { genId, clone } from './core/util.js';
import { DEMO_COURSES } from './demo.js';
import { courseWeekNumber, staysBehind, strayedStart, officialCorrection, beginsAt } from './core/semester.js';
import { courseAdditions } from './core/lookup.js';

export function createActions(store) {
    const findCourse = (draft, id) => draft.courses.find(c => c.id === id);
    const touch = (course, stamp) => { course.updatedAt = stamp; };

    /** Move the app to other semester dates. Courses of the previous semester keep their own week 1. */
    function moveSemester(d, fields, stamp) {
        const from = { ...d.semester };
        Object.assign(d.semester, { custom: false }, fields, { updatedAt: stamp });
        for (const c of d.courses) {
            if (!staysBehind(c, from, d.semester, d.progress[c.id])) continue;
            c.semesterStart = from.startDate;
            touch(c, stamp);
        }
    }

    /** Units whose weeks are over, and meetings / assignments / exams dated before today. */
    function markPast(d, courseIds, today, stamp) {
        let n = 0;
        for (const c of d.courses.filter(x => courseIds.includes(x.id))) {
            const week = courseWeekNumber(c, d.semester, today);
            const past = [
                ...c.units.filter(u => u.endWeek < week),
                ...['meetings', 'assignments', 'exams'].flatMap(k => c[k].filter(i => i.date && i.date < today)),
            ];
            for (const it of past) {
                if (d.progress[c.id]?.[it.id]?.done) continue;
                setProgress(d, c.id, it.id, { done: true }, stamp);
                n++;
            }
        }
        return n;
    }

    function setProgress(draft, courseId, itemId, patch, stamp) {
        draft.progress[courseId] = draft.progress[courseId] || {};
        const prev = draft.progress[courseId][itemId] || { done: false };
        const next = { ...prev, ...patch, at: stamp };
        if (next.grade === null || next.grade === undefined) delete next.grade;
        draft.progress[courseId][itemId] = next;
        return next;
    }

    return {
        // ---------------------------------------------------- progress
        toggleDone(courseId, itemId) {
            return store.commit('סימון', (d, stamp) => {
                const cur = !!d.progress[courseId]?.[itemId]?.done;
                return setProgress(d, courseId, itemId, { done: !cur }, stamp).done;
            });
        },
        setDone(courseId, itemId, done) {
            return store.commit('סימון', (d, stamp) => setProgress(d, courseId, itemId, { done }, stamp));
        },
        setGrade(courseId, itemId, grade, { markDone = true } = {}) {
            return store.commit('עדכון ציון', (d, stamp) => {
                const patch = { grade: grade === null || grade === '' || Number.isNaN(grade) ? null : Number(grade) };
                if (markDone && patch.grade !== null) patch.done = true;
                setProgress(d, courseId, itemId, patch, stamp);
            });
        },

        // ---------------------------------------------------- courses
        addCourse(raw, { progress = {}, label = 'הוספת קורס' } = {}) {
            return store.commit(label, (d, stamp) => {
                const taken = new Set(d.courses.map(c => c.id));
                const { course, progress: inline } = normalizeCourse({ ...raw, updatedAt: stamp }, taken);
                if (!raw.color) course.color = COURSE_COLORS[d.courses.length % COURSE_COLORS.length];
                d.courses.push(course);
                const p = { ...inline, ...progress };
                if (Object.keys(p).length) d.progress[course.id] = p;
                delete d.tombstones[`c:${course.id}`];
                return course.id;
            });
        },
        updateCourse(courseId, fields) {
            store.commit('עדכון פרטי קורס', (d, stamp) => {
                const c = findCourse(d, courseId);
                if (!c) return;
                const merged = { ...c, ...fields, grading: { ...c.grading, ...(fields.grading || {}) } };
                const { course } = normalizeCourse(merged, new Set());
                course.id = c.id;
                Object.keys(c).forEach(k => delete c[k]);
                Object.assign(c, course);
                touch(c, stamp);
            });
        },
        /** Replace a course's full content (advanced JSON editing). Keeps id and progress for surviving items. */
        replaceCourseContent(courseId, raw) {
            store.commit('עריכת קורס ב-JSON', (d, stamp) => {
                const idx = d.courses.findIndex(c => c.id === courseId);
                if (idx === -1) return;
                const { course, progress } = normalizeCourse({ ...raw, id: courseId }, new Set());
                course.id = courseId;
                touch(course, stamp);
                d.courses[idx] = course;
                const ids = new Set(TRACKED.flatMap(k => course[k].map(i => i.id)));
                const existing = d.progress[courseId] || {};
                const kept = Object.fromEntries(Object.entries(existing).filter(([id]) => ids.has(id)));
                d.progress[courseId] = { ...kept, ...progress };
            });
        },
        deleteCourse(courseId) {
            const name = store.state.courses.find(c => c.id === courseId)?.name || '';
            store.commit(`מחיקת "${name}"`, (d, stamp) => {
                d.courses = d.courses.filter(c => c.id !== courseId);
                delete d.progress[courseId];
                d.tasks = d.tasks.map(t => (t.courseId === courseId ? { ...t, courseId: '', updatedAt: stamp } : t));
                d.tombstones[`c:${courseId}`] = stamp;
            }, { snapshot: true });
        },
        moveCourse(courseId, delta) {
            store.commit('סידור קורסים', d => {
                const i = d.courses.findIndex(c => c.id === courseId);
                const j = i + delta;
                if (i === -1 || j < 0 || j >= d.courses.length) return;
                [d.courses[i], d.courses[j]] = [d.courses[j], d.courses[i]];
            });
        },

        // ---------------------------------------------------- items
        saveItem(courseId, kind, item) {
            return store.commit(item.id ? 'עדכון פריט' : 'הוספת פריט', (d, stamp) => {
                const c = findCourse(d, courseId);
                if (!c || !COLLECTIONS.includes(kind)) return null;
                const list = c[kind];
                const existing = item.id ? list.find(i => i.id === item.id) : null;
                // Run the item through the course normaliser to validate fields.
                const probe = normalizeCourse({ name: 'x', [kind]: [{ ...(existing || {}), ...item, id: 'probe' }] }).course[kind][0];
                delete probe.id;
                let id = existing?.id;
                if (existing) {
                    Object.keys(existing).filter(k => k !== 'id' && k !== 'local').forEach(k => delete existing[k]);
                    Object.assign(existing, probe);
                } else {
                    const ids = new Set(COLLECTIONS.flatMap(k => c[k].map(i => i.id)));
                    do { id = genId(kind[0]); } while (ids.has(id));
                    list.push({ id, ...probe, ...(c.source ? { local: true } : {}) });
                }
                sortCourseItems(c);
                touch(c, stamp);
                return id;
            });
        },
        /** Add several items in one undoable step (e.g. a weekly-repeating meeting). */
        addItems(courseId, kind, items) {
            return store.commit(items.length > 1 ? `הוספת ${items.length} פריטים` : 'הוספת פריט', (d, stamp) => {
                const c = findCourse(d, courseId);
                if (!c || !COLLECTIONS.includes(kind)) return 0;
                const ids = new Set(COLLECTIONS.flatMap(k => c[k].map(i => i.id)));
                const probes = normalizeCourse({ name: 'x', [kind]: items.map((it, i) => ({ ...it, id: `p${i}` })) }).course[kind];
                for (const probe of probes) {
                    let id;
                    do { id = genId(kind[0]); } while (ids.has(id));
                    ids.add(id);
                    c[kind].push({ ...probe, id, ...(c.source ? { local: true } : {}) });
                }
                sortCourseItems(c);
                touch(c, stamp);
                return probes.length;
            });
        },
        /** Joining mid-semester: mark everything already behind us as done. */
        markPastDone(courseIds, today) {
            return store.commit('סימון מה שכבר עבר', (d, stamp) => markPast(d, courseIds, today, stamp));
        },
        deleteItem(courseId, kind, itemId) {
            store.commit('מחיקת פריט', (d, stamp) => {
                const c = findCourse(d, courseId);
                if (!c) return;
                c[kind] = c[kind].filter(i => i.id !== itemId);
                if (d.progress[courseId]) delete d.progress[courseId][itemId];
                if (TRACKED.includes(kind)) d.tombstones[`i:${courseId}:${itemId}`] = stamp;
                touch(c, stamp);
            });
        },

        // ---------------------------------------------------- personal tasks
        addTask({ title, date = '', courseId = '' }) {
            store.commit('הוספת משימה', (d, stamp) => {
                d.tasks.push({ id: genId('t'), title: String(title).slice(0, 300), date, courseId, done: false, createdAt: stamp, updatedAt: stamp });
            });
        },
        updateTask(taskId, fields) {
            store.commit('עדכון משימה', (d, stamp) => {
                const t = d.tasks.find(x => x.id === taskId);
                if (t) Object.assign(t, fields, { updatedAt: stamp });
            });
        },
        toggleTask(taskId) {
            store.commit('סימון משימה', (d, stamp) => {
                const t = d.tasks.find(x => x.id === taskId);
                if (t) Object.assign(t, { done: !t.done, updatedAt: stamp });
            });
        },
        deleteTask(taskId) {
            store.commit('מחיקת משימה', (d, stamp) => {
                d.tasks = d.tasks.filter(t => t.id !== taskId);
                d.tombstones[`t:${taskId}`] = stamp;
            });
        },
        clearDoneTasks() {
            store.commit('ניקוי משימות שבוצעו', (d, stamp) => {
                d.tasks.filter(t => t.done).forEach(t => { d.tombstones[`t:${t.id}`] = stamp; });
                d.tasks = d.tasks.filter(t => !t.done);
            });
        },

        // ---------------------------------------------------- semester & settings
        setSemester(fields) {
            store.commit('עדכון תאריכי הסמסטר', (d, stamp) => {
                moveSemester(d, fields, stamp);
            });
        },
        /** Correct the semester to the institution's calendar. Returns { from, to }, or null when it was right. */
        alignSemester(index) {
            const to = officialCorrection(store.state, index);
            if (!to) return null;
            const from = { ...store.state.semester };
            store.commit('תאריכי הסמסטר לפי המוסד', (d, stamp) => {
                for (const c of d.courses) if (beginsAt(c, from, to)) { c.semesterStart = from.startDate; touch(c, stamp); }
                moveSemester(d, to, stamp);
            }, { undoable: false });
            return { from, to };
        },
        /** Give courses that were dragged into a later semester their real week 1 back. Returns them. */
        restoreCourseStarts(index) {
            const strayed = store.state.courses.map(c => ({ id: c.id, name: c.name, start: strayedStart(c, store.state.semester, index) })).filter(c => c.start);
            if (strayed.length) {
                store.commit('תיקון שבועות הלימוד', (d, stamp) => {
                    for (const { id, start } of strayed) { const c = findCourse(d, id); c.semesterStart = start; touch(c, stamp); }
                }, { undoable: false });
            }
            return strayed;
        },
        setSettings(fields) {
            store.commit('עדכון הגדרות', (d, stamp) => {
                Object.assign(d.settings, fields, { updatedAt: stamp });
            }, { undoable: false });
        },

        // ---------------------------------------------------- bulk
        /** Add courses from another state (template link, program, import). Skips ids already present. */
        addCoursesFrom(incoming, { replace = false, semester = null, label = 'הוספת קורסים', pastDone = null } = {}) {
            const next = normalizeState(incoming);
            return store.commit(label, (d, stamp) => {
                if (replace) {
                    d.courses.forEach(c => { d.tombstones[`c:${c.id}`] = stamp; });
                    d.courses = [];
                    d.progress = {};
                }
                if (semester) moveSemester(d, semester, stamp);
                const theirs = incoming.semester?.startDate ? next.semester.startDate : '';
                const addedIds = [];
                for (const c of next.courses) {
                    if (d.courses.some(x => x.id === c.id)) continue;
                    const own = c.semesterStart || (theirs && theirs !== d.semester.startDate ? theirs : '');
                    d.courses.push({ ...clone(c), ...(own ? { semesterStart: own } : {}), updatedAt: stamp });
                    if (next.progress[c.id]) d.progress[c.id] = clone(next.progress[c.id]);
                    delete d.tombstones[`c:${c.id}`];
                    addedIds.push(c.id);
                }
                if (pastDone) markPast(d, addedIds, pastDone, stamp);
                return addedIds.length;
            }, { snapshot: true });
        },
        /**
         * New courses plus additions to existing ones (js/ui/import.js), as one undoable step.
         * updates: [{ courseId, course }]; only what the course is missing is added.
         */
        importCourses(incoming, { updates = [], semester = null, pastDone = null, label = 'הוספת קורסים' } = {}) {
            const next = normalizeState(incoming);
            return store.commit(label, (d, stamp) => {
                if (semester) moveSemester(d, semester, stamp);
                const ids = next.courses.map(c => {
                    d.courses.push({ ...clone(c), updatedAt: stamp });
                    return c.id;
                });
                let completed = 0;
                for (const { courseId, course, replaceUnits = false } of updates) {
                    const c = findCourse(d, courseId);
                    if (!c) continue;
                    const add = courseAdditions(c, course, { replaceUnits });
                    if (replaceUnits && add.units.length) {
                        for (const u of c.units) { d.tombstones[`i:${courseId}:${u.id}`] = stamp; delete d.progress[courseId]?.[u.id]; }
                        c.units = [];
                    }
                    for (const { id, ...fields } of add.filled) Object.assign(c.assignments.find(a => a.id === id), fields);
                    const lists = Object.fromEntries(COLLECTIONS.map(k => [k, [
                        ...c[k], ...(add[k] || []).map(x => ({ ...x, ...(c.source ? { local: true } : {}) })),
                    ]]));
                    const count = COLLECTIONS.reduce((n, k) => n + (add[k]?.length || 0), 0) + Object.keys(add.fields).length + add.filled.length;
                    if (!count) continue;
                    const before = new Set(COLLECTIONS.flatMap(k => c[k].map(i => i.id)));
                    const { course: merged } = normalizeCourse({ ...c, ...add.fields, grading: { ...c.grading, ...add.fields.grading }, ...lists }, new Set());
                    Object.keys(c).forEach(k => delete c[k]);
                    Object.assign(c, merged, { id: courseId });
                    touch(c, stamp);
                    if (pastDone) {
                        for (const it of TRACKED.filter(k => k !== 'units').flatMap(k => c[k])) {
                            if (!before.has(it.id) && it.date && it.date < pastDone) setProgress(d, c.id, it.id, { done: true }, stamp);
                        }
                    }
                    completed++;
                }
                if (pastDone) markPast(d, ids, pastDone, stamp);
                return { ids, completed };
            }, { snapshot: true });
        },
        mergeFrom(incoming, label = 'מיזוג נתונים') {
            const next = normalizeState(incoming);
            store.commit(label, d => {
                const merged = mergeStates(d, next);
                Object.keys(d).forEach(k => delete d[k]);
                Object.assign(d, merged);
            }, { snapshot: true });
        },
        replaceAll(incoming, label = 'החלפת כל הנתונים') {
            store.replace(incoming, label);
        },
        updateFromCatalog(courseId, catalogCourse, hash) {
            store.commit('עדכון קורס מהמאגר', (d, stamp) => {
                const idx = d.courses.findIndex(c => c.id === courseId);
                if (idx === -1) return;
                const { course, removedItemIds } = applyCatalogUpdate(d.courses[idx], catalogCourse, stamp);
                course.source = { ...(d.courses[idx].source || {}), ...(catalogCourse.source || {}), hash };
                d.courses[idx] = course;
                removedItemIds.forEach(id => { if (d.progress[courseId]) delete d.progress[courseId][id]; });
            }, { snapshot: true });
        },
        loadDemo() {
            const today = new Date();
            return this.addCoursesFrom(DEMO_COURSES(today), { label: 'טעינת קורסים לדוגמה', semester: DEMO_COURSES.semester(today) });
        },
    };
}
