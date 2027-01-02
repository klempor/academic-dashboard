// Data model v3, normalisation and migration from v2.
//
// v3 separates *course content* (shareable, may come from the community catalog)
// from *personal progress* (done / grade per item), so catalog updates, sync and
// sharing never clobber what the student has marked.
//
// state = {
//   schemaVersion: 3,
//   semester:  { startDate, endDate, name, institution, custom?, updatedAt },
//   settings:  { appearance: 'system'|'light'|'dark', accent, celebrations, updatedAt },
//   courses:   [Course],
//   progress:  { [courseId]: { [itemId]: { done, grade, at } } },
//   tasks:     [{ id, title, date, courseId, done, createdAt, updatedAt }],
//   tombstones:{ ['c:'+courseId | 'i:'+courseId+':'+itemId | 't:'+taskId]: ISO },
//   meta:      { createdAt, updatedAt, deviceId }
// }

import { isValidISODate, isValidTime } from './dates.js';
import { SAFE_ID_RE, genId, isObj, toNumber, str, safeUrl, safeColor, clamp, nowStamp } from './util.js';

export const SCHEMA_VERSION = 3;

export const DEFAULT_SEMESTER = { startDate: '2026-10-25', endDate: '2027-01-31', name: '', institution: '' };

export const COLLECTIONS = ['units', 'meetings', 'assignments', 'exams', 'links'];
export const TRACKED = ['units', 'meetings', 'assignments', 'exams'];
const ID_PREFIX = { units: 'u', meetings: 'm', assignments: 'a', exams: 'e', links: 'l' };

export const MEETING_TYPES = {
    lecture: 'הרצאה',
    tutorial: 'תרגול',
    lab: 'מעבדה',
    meeting: 'מפגש',
    other: 'אחר',
};

export const LINK_ICONS = {
    globe: 'אתר',
    video: 'וידאו / זום',
    folder: 'חומרי לימוד',
    chat: 'פורום / צ׳אט',
    book: 'ספר / קריאה',
    doc: 'מסמך',
    link: 'קישור',
};

export const ACCENTS = {
    blue: { name: 'כחול', light: '#007aff', dark: '#0a84ff' },
    indigo: { name: 'אינדיגו', light: '#5856d6', dark: '#5e5ce6' },
    purple: { name: 'סגול', light: '#af52de', dark: '#bf5af2' },
    pink: { name: 'ורוד', light: '#ff2d55', dark: '#ff375f' },
    orange: { name: 'כתום', light: '#ff9500', dark: '#ff9f0a' },
    green: { name: 'ירוק', light: '#34c759', dark: '#30d158' },
    teal: { name: 'טורקיז', light: '#30b0c7', dark: '#40c8e0' },
    graphite: { name: 'גרפיט', light: '#8e8e93', dark: '#98989d' },
};

/** Course colour swatches (Apple system palette). */
export const COURSE_COLORS = ['#007aff', '#5856d6', '#af52de', '#ff2d55', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#30b0c7', '#00c7be', '#a2845e', '#8e8e93'];

const LEGACY_THEME_ACCENT = {
    dark_slate: 'blue', royal_indigo: 'indigo', emerald_mint: 'green',
    purple_amethyst: 'purple', sunset_rose: 'pink', amber_dusk: 'orange',
};

export function createEmptyState(now = new Date()) {
    const stamp = nowStamp(now);
    return {
        schemaVersion: SCHEMA_VERSION,
        // Untouched defaults carry no stamp, so any real value from another device wins a merge.
        semester: { ...DEFAULT_SEMESTER, updatedAt: '' },
        settings: { appearance: 'system', accent: 'blue', celebrations: true, updatedAt: '' },
        courses: [],
        progress: {},
        tasks: [],
        tombstones: {},
        meta: { createdAt: stamp, updatedAt: stamp, deviceId: genId('d') },
    };
}

// ---------------------------------------------------------------- items

function normIcon(icon) {
    const s = String(icon ?? '').replace(/^fa-/, '');
    const legacy = { comments: 'chat', 'book-open': 'book', 'file': 'doc', 'file-lines': 'doc', 'link': 'link' };
    const name = legacy[s] || s;
    return LINK_ICONS[name] ? name : 'globe';
}

function normTime(t) {
    return isValidTime(t) ? String(t).padStart(5, '0') : '';
}

const ITEM_NORMALIZERS = {
    units(u) {
        const startWeek = clamp(Math.round(toNumber(u.startWeek, 1)), 1, 60);
        const endWeek = clamp(Math.round(toNumber(u.endWeek, startWeek)), startWeek, 60);
        return { title: str(u.title, 300) || 'יחידה', startWeek, endWeek, hours: toNumber(u.hours, null) };
    },
    meetings(m) {
        return {
            title: str(m.title, 300) || 'מפגש',
            date: isValidISODate(m.date) ? m.date : '',
            time: normTime(m.time),
            endTime: normTime(m.endTime),
            type: MEETING_TYPES[m.type] ? m.type : 'meeting',
            location: str(m.location, 200),
            url: safeUrl(m.url),
        };
    },
    assignments(a) {
        return {
            title: str(a.title, 300) || 'מטלה',
            date: isValidISODate(a.date) ? a.date : '',
            time: normTime(a.time),
            points: Math.max(0, toNumber(a.points, 0)),
            mandatory: !!a.mandatory,
        };
    },
    exams(e) {
        return {
            title: str(e.title, 300) || 'בחינה',
            date: isValidISODate(e.date) ? e.date : '',
            time: normTime(e.time),
            endTime: normTime(e.endTime),
            moed: ['א', 'ב', 'ג', 'מיוחד'].includes(e.moed) ? e.moed : '',
            location: str(e.location, 200),
        };
    },
    links(l) {
        return { title: str(l.title, 200) || 'קישור', url: safeUrl(l.url), icon: normIcon(l.icon) };
    },
};

function cleanItem(kind, raw) {
    const item = ITEM_NORMALIZERS[kind](raw);
    for (const k of Object.keys(item)) {
        if (item[k] === '' || item[k] === null || item[k] === false) {
            if (!['title', 'date', 'startWeek', 'endWeek', 'points'].includes(k)) delete item[k];
        }
    }
    if (raw.local) item.local = true;
    if (raw.note) item.note = str(raw.note, 2000);
    return item;
}

// ---------------------------------------------------------------- courses

/**
 * Normalise one course (from storage, a JSON file, the catalog or a v2 backup).
 * Returns { course, progress } where progress holds any completed/grade flags found
 * on the items (v2 files keep them inline).
 */
export function normalizeCourse(raw, takenCourseIds = new Set(), now = new Date()) {
    const src = isObj(raw) ? raw : {};
    const course = {
        id: '',
        name: str(src.name, 200) || 'קורס ללא שם',
        code: str(src.code, 40),
        emoji: str(src.emoji, 16),
        instructor: str(src.instructor, 200),
        time: str(src.time, 200),
        color: safeColor(src.color, '#007aff'),
        credits: toNumber(src.credits, null),
        minRequiredPoints: toNumber(src.minRequiredPoints, null),
        grading: {
            examWeight: (() => { const w = toNumber(src.grading?.examWeight, null); return w === null ? null : clamp(w, 0, 100); })(),
        },
        institution: str(src.institution, 80),
        semester: str(src.semester, 40),
        semesterStart: isValidISODate(src.semesterStart) ? src.semesterStart : '',
        source: isObj(src.source) && src.source.catalogId
            ? { catalogId: str(src.source.catalogId, 120), hash: str(src.source.hash, 40), path: str(src.source.path, 400) }
            : null,
        updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : nowStamp(now),
    };

    const id = src.id === undefined || src.id === null ? '' : String(src.id);
    course.id = SAFE_ID_RE.test(id) && !takenCourseIds.has(id) ? id : freshId('c', takenCourseIds);
    takenCourseIds.add(course.id);

    const progress = {};
    const takenItemIds = new Set();
    for (const kind of COLLECTIONS) {
        const list = Array.isArray(src[kind]) ? src[kind].filter(isObj) : [];
        course[kind] = list.map(rawItem => {
            const item = cleanItem(kind, rawItem);
            const rid = rawItem.id === undefined || rawItem.id === null ? '' : String(rawItem.id);
            item.id = SAFE_ID_RE.test(rid) && !takenItemIds.has(rid) ? rid : freshId(ID_PREFIX[kind], takenItemIds);
            takenItemIds.add(item.id);
            if (TRACKED.includes(kind)) {
                const grade = toNumber(rawItem.grade, null);
                if (rawItem.completed === true || grade !== null) {
                    progress[item.id] = { done: !!rawItem.completed, ...(grade !== null ? { grade } : {}), at: course.updatedAt };
                }
            }
            return reorderKeys(item);
        });
    }
    sortCourseItems(course);
    if (course.grading.examWeight === null) delete course.grading.examWeight;
    for (const k of ['code', 'emoji', 'instructor', 'time', 'institution', 'semester', 'semesterStart']) {
        if (!course[k]) delete course[k];
    }
    if (course.credits === null) delete course.credits;
    if (course.minRequiredPoints === null) delete course.minRequiredPoints;
    if (!course.source) delete course.source;
    return { course, progress };
}

function reorderKeys(item) {
    const { id, ...rest } = item;
    return { id, ...rest };
}

function freshId(prefix, taken) {
    let id;
    do { id = genId(prefix); } while (taken.has(id));
    return id;
}

export function sortCourseItems(course) {
    const dt = x => `${x.date || '9999-99-99'}T${x.time || '99:99'}`;
    course.units.sort((a, b) => a.startWeek - b.startWeek || a.endWeek - b.endWeek);
    course.meetings.sort((a, b) => dt(a).localeCompare(dt(b)));
    course.assignments.sort((a, b) => dt(a).localeCompare(dt(b)));
    course.exams.sort((a, b) => dt(a).localeCompare(dt(b)));
}

// ---------------------------------------------------------------- state

function normProgressEntry(e) {
    if (!isObj(e)) return null;
    const out = { done: !!e.done, at: typeof e.at === 'string' ? e.at : nowStamp() };
    const grade = toNumber(e.grade, null);
    if (grade !== null) out.grade = clamp(grade, 0, 120);
    if (e.note) out.note = str(e.note, 2000);
    return out;
}

function normTask(t) {
    if (!isObj(t)) return null;
    const stamp = nowStamp();
    return {
        id: SAFE_ID_RE.test(String(t.id ?? '')) ? String(t.id) : genId('t'),
        title: str(t.title, 300) || 'משימה',
        date: isValidISODate(t.date) ? t.date : '',
        courseId: SAFE_ID_RE.test(String(t.courseId ?? '')) ? String(t.courseId) : '',
        done: !!t.done,
        ...(t.source === 'agent' ? { source: 'agent' } : {}),
        createdAt: typeof t.createdAt === 'string' ? t.createdAt : stamp,
        updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : stamp,
    };
}

/** Accepts v3 state, a v2 state, a v2 backup array, or garbage; always returns valid v3 state. */
export function normalizeState(raw, now = new Date()) {
    if (Array.isArray(raw)) raw = { courses: raw };
    if (!isObj(raw)) return createEmptyState(now);
    if (raw.schemaVersion !== SCHEMA_VERSION) return migrateV2(raw, now);

    const base = createEmptyState(now);
    const state = {
        schemaVersion: SCHEMA_VERSION,
        semester: normSemester(raw.semester, base.semester),
        settings: normSettings(raw.settings, base.settings),
        courses: [],
        progress: {},
        tasks: (Array.isArray(raw.tasks) ? raw.tasks : []).map(normTask).filter(Boolean),
        tombstones: {},
        meta: {
            createdAt: raw.meta?.createdAt || base.meta.createdAt,
            updatedAt: raw.meta?.updatedAt || base.meta.updatedAt,
            deviceId: SAFE_ID_RE.test(String(raw.meta?.deviceId ?? '')) ? raw.meta.deviceId : base.meta.deviceId,
        },
    };

    const taken = new Set();
    for (const rawCourse of Array.isArray(raw.courses) ? raw.courses : []) {
        const { course, progress } = normalizeCourse(rawCourse, taken, now);
        state.courses.push(course);
        const stored = isObj(raw.progress) && isObj(raw.progress[rawCourse.id]) ? raw.progress[rawCourse.id] : {};
        const merged = { ...progress };
        const itemIds = new Set(TRACKED.flatMap(k => course[k].map(i => i.id)));
        for (const [itemId, entry] of Object.entries(stored)) {
            const e = normProgressEntry(entry);
            if (e && itemIds.has(itemId)) merged[itemId] = e;
        }
        if (Object.keys(merged).length) state.progress[course.id] = merged;
    }

    if (isObj(raw.tombstones)) {
        for (const [k, v] of Object.entries(raw.tombstones)) {
            if (typeof v === 'string' && /^[cit]:/.test(k)) state.tombstones[k] = v;
        }
    }
    return state;
}

function normSemester(s, fallback) {
    if (!isObj(s)) return { ...fallback };
    const startDate = isValidISODate(s.startDate) ? s.startDate : fallback.startDate;
    const endDate = isValidISODate(s.endDate) && s.endDate >= startDate ? s.endDate : (startDate === fallback.startDate ? fallback.endDate : startDate);
    return {
        startDate, endDate,
        name: str(s.name, 80),
        institution: str(s.institution, 80),
        ...(s.custom ? { custom: true } : {}), // dates the student typed; they win over the institution's calendar
        updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : fallback.updatedAt,
    };
}

function normSettings(s, fallback) {
    if (!isObj(s)) return { ...fallback };
    return {
        appearance: ['system', 'light', 'dark'].includes(s.appearance) ? s.appearance : 'system',
        accent: ACCENTS[s.accent] ? s.accent : 'blue',
        celebrations: s.celebrations !== false,
        updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : fallback.updatedAt,
    };
}

/** v2 (single-file app ≤ 2.3.11) → v3. Completed flags and grades move into `progress`. */
export function migrateV2(raw, now = new Date()) {
    const state = createEmptyState(now);
    if (isValidISODate(raw.semesterStartDate)) state.semester.startDate = raw.semesterStartDate;
    if (isValidISODate(raw.semesterEndDate) && raw.semesterEndDate >= state.semester.startDate) {
        state.semester.endDate = raw.semesterEndDate;
    }
    if (raw.semesterStartDate || raw.semesterEndDate) state.semester.updatedAt = nowStamp(now);
    if (raw.theme) state.settings.updatedAt = nowStamp(now);
    if (raw.theme && LEGACY_THEME_ACCENT[raw.theme]) {
        // v2 was dark-only; keep returning users on dark with their accent.
        state.settings.appearance = 'dark';
        state.settings.accent = LEGACY_THEME_ACCENT[raw.theme];
    }
    const taken = new Set();
    for (const rawCourse of Array.isArray(raw.courses) ? raw.courses : []) {
        const { course, progress } = normalizeCourse(rawCourse, taken, now);
        // v2 used a default of 15 required points when unset.
        if (course.minRequiredPoints === undefined && rawCourse && !('minRequiredPoints' in rawCourse) && course.assignments.some(a => a.points > 0)) {
            course.minRequiredPoints = 15;
        }
        state.courses.push(course);
        if (Object.keys(progress).length) state.progress[course.id] = progress;
    }
    return state;
}

// ---------------------------------------------------------------- export

/**
 * A plain course file (the format of courses/…/*.json), readable by older app versions too.
 * mode: 'personal' keeps completed/grade from progress; 'community' strips everything personal.
 */
export function exportCourseFile(course, progress = {}, mode = 'community') {
    const personal = mode === 'personal';
    const out = {
        id: course.id,
        name: course.name,
        ...(course.code ? { code: course.code } : {}),
        ...(course.emoji ? { emoji: course.emoji } : {}),
        ...(course.instructor ? { instructor: course.instructor } : {}),
        ...(course.time ? { time: course.time } : {}),
        color: course.color,
        ...(course.credits !== undefined ? { credits: course.credits } : {}),
        ...(course.minRequiredPoints !== undefined ? { minRequiredPoints: course.minRequiredPoints } : {}),
        ...(course.grading?.examWeight !== undefined ? { grading: { examWeight: course.grading.examWeight } } : {}),
        ...(course.institution ? { institution: course.institution } : {}),
        ...(course.semester ? { semester: course.semester } : {}),
        ...(course.semesterStart ? { semesterStart: course.semesterStart } : {}),
    };
    for (const kind of COLLECTIONS) {
        out[kind] = course[kind].map(item => {
            const { local, note, ...rest } = item;
            if (!TRACKED.includes(kind)) return rest;
            const p = progress[item.id];
            const flags = { completed: personal ? !!p?.done : false };
            if (personal && p?.grade !== undefined) flags.grade = p.grade;
            return { ...rest, ...flags };
        });
    }
    return out;
}

/** Item kind + object for an item id within a course. */
export function findItem(course, itemId) {
    for (const kind of COLLECTIONS) {
        const item = course[kind].find(i => i.id === itemId);
        if (item) return { kind, item };
    }
    return null;
}
