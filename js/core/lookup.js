// University course lookup: maps each source's raw data to one "draft" shape, and a draft
// (plus the groups the student picked) to a course in the app's own format.
// Pure functions only; fetching lives in js/services/university.js.
//
// Draft: { institution, code, name, credits, instructor, examWeight, semesterName,
//          semester: { startDate, endDate } | null,
//          groups: [{ id, kind, label, code, teachers, slots: [{day,time,endTime,location}], dates: [{date,time,endTime,location}] }],
//          units, meetings, assignments, exams, links, notes: [string], weekly: boolean }

import { addDays, weekdayOf, startOfWeek, diffDays, isValidISODate, isValidTime, HEBREW_DAYS } from './dates.js';
import { sortBy } from './util.js';

export const UNIVERSITIES = {
    huji: { id: 'huji', name: 'האוניברסיטה העברית', short: 'העברית', codeHint: 'לדוגמה 71074', credit: 'השנתון הרשמי של האוניברסיטה העברית' },
    tau: { id: 'tau', name: 'אוניברסיטת תל אביב', short: 'תל אביב', codeHint: 'לדוגמה 0366-1101', credit: 'הנתונים הציבוריים של עמותת ארזים' },
    technion: { id: 'technion', name: 'הטכניון', short: 'הטכניון', codeHint: 'לדוגמה 01040031', credit: 'מאגר הקורסים הקהילתי של הטכניון' },
    openu: { id: 'openu', name: 'האוניברסיטה הפתוחה', short: 'הפתוחה', codeHint: 'לדוגמה 20425', credit: 'קטלוג האוניברסיטה הפתוחה' },
};

const DAY_LETTERS = { א: 0, ב: 1, ג: 2, ד: 3, ה: 4, ו: 5, ש: 6 };
const pad = n => String(n).padStart(2, '0');
const clean = s => String(s ?? '').replace(/[\u200e\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim();
const he = o => clean(o?.he || o?.en || '');

/** Which semester a student most likely wants to add courses for. Year = the academic year's end year. */
export function likelySemester(today) {
    const [y, m, d] = today.split('-').map(Number);
    if (m >= 7) return { year: y + 1, term: 'a' };
    if (m === 1 && d < 20) return { year: y, term: 'a' };
    return { year: y, term: 'b' };
}

/** Course numbers in free text ("71074, 0366-1101"), when the text is only numbers. */
export function parseCodes(text) {
    const parts = String(text || '').split(/[\s,;]+/).filter(Boolean);
    if (!parts.length || !parts.every(p => /^\d{5,9}$|^\d{4}-\d{4}$/.test(p))) return [];
    return [...new Set(parts.map(p => p.replace(/\D/g, '')))];
}

/** Same course number regardless of dashes and leading zeros. */
export const sameCode = (a, b) => {
    const n = s => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
    return !!n(a) && n(a) === n(b);
};

/** Open University assignments: ממ"ן 11, ממ"ח 01, מטלת אופ"ל 02, מטלה 03. */
export const ASSIGNMENT = /(ממ"?ן|ממ"?ח|(?:מטלת\s+)?אופ"?ל|מטלה)\s*(?:מס'?\s*)?(\d{1,2})(?!\d|[./]\s?\d)/g;
export const assignmentKind = k => (/ן$/.test(k) ? 'ממ"ן' : /ח$/.test(k) ? 'ממ"ח' : /ל$/.test(k) ? 'מטלת אופ"ל' : 'מטלה');
/** 'ממ״ן 11 (תכנות)' and 'ממ"ן 11' are the same assignment. */
export function assignmentKey(title) {
    const m = new RegExp(ASSIGNMENT.source).exec(clean(title).replace(/[״”“]/g, '"'));
    return m ? `${assignmentKind(m[1])}${Number(m[2])}` : '';
}

export function kindOf(label) {
    const s = clean(label);
    if (/מעבדה/.test(s) && !/שי?עור/.test(s)) return 'lab';
    if (/הרצאה|שי?עור|סמינר/.test(s)) return 'lecture';
    if (/תרג(ול|יל)/.test(s)) return 'tutorial';
    return 'meeting';
}

// ------------------------------------------------------------------ calendar

const hebrewFmt = (() => {
    try { return new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch { return null; }
})();

/** Holidays when no Israeli university teaches. (Shorter breaks differ between institutions.) */
export function isHoliday(iso) {
    if (!hebrewFmt) return false;
    const p = Object.fromEntries(hebrewFmt.formatToParts(new Date(`${iso}T12:00:00Z`)).map(x => [x.type, x.value]));
    const d = Number(p.day);
    switch (p.month) {
        case 'Tishri': return [1, 2, 9, 10].includes(d) || (d >= 14 && d <= 22);
        case 'Nisan': return d >= 14 && d <= 21;
        case 'Sivan': return d === 5 || d === 6;
        default: return false;
    }
}

/** Weekly slots → dated meetings between two dates, skipping holidays. */
export function expandWeekly(slot, startDate, endDate) {
    if (!isValidISODate(startDate) || !isValidISODate(endDate) || !(slot.day >= 0 && slot.day <= 6)) return [];
    const out = [];
    let date = addDays(startDate, (slot.day - weekdayOf(startDate) + 7) % 7);
    for (; date <= endDate && out.length < 60; date = addDays(date, 7)) {
        if (!isHoliday(date)) out.push({ date, time: slot.time, endTime: slot.endTime, location: slot.location || '' });
    }
    return out;
}

/**
 * The booklet's meeting weeks × the study group's day and hour → dated meetings.
 * A date or an hour the schedule itself states wins, and needs no group.
 * Meetings that would fall on a holiday are returned in `skipped`.
 */
export function groupMeetings(meetingWeeks, group = null) {
    const dates = [], skipped = [];
    for (const w of meetingWeeks || []) {
        if (w.date) {
            const slot = group?.slots.find(s => s.day === weekdayOf(w.date)) || group?.slots[0];
            dates.push({ date: w.date, time: w.time || slot?.time || '', endTime: w.time ? w.endTime || '' : slot?.endTime || '', location: slot?.location || '' });
            continue;
        }
        if (!group) continue;
        for (const slot of group.slots) {
            const date = addDays(startOfWeek(w.start), slot.day);
            if (date < w.start) continue; // the semester opened mid-week, after this day
            (isHoliday(date) ? skipped : dates).push({ date, time: slot.time, endTime: slot.endTime || '', location: slot.location || '' });
        }
    }
    return { dates, skipped };
}

export const slotText = s => `${HEBREW_DAYS[s.day] ? `יום ${HEBREW_DAYS[s.day]}` : ''} ${s.time}${s.endTime ? `–${s.endTime}` : ''}`.trim();

export function groupText(g) {
    const when = g.when || g.slots.map(slotText).join(', ') || (g.dates.length ? `${g.dates.length} מפגשים` : 'בלי שעות קבועות');
    // Isolated and unbreakable, so "1-01" keeps its order inside Hebrew text.
    return [when, g.teachers, g.place, g.code && `קבוצה \u2066${g.code.replace(/-/g, '\u2011')}\u2069`].filter(Boolean).join(' · ');
}

/** Meetings whose day or hour the schedule leaves to the study group. */
export const needsGroup = draft => !!draft.meetingWeeks?.some(w => !w.date || !w.time);

/** Groups that meet, by kind label and in teaching order: [{ label, kind, options }] */
export function groupChoices(draft) {
    const order = { lecture: 0, tutorial: 1, lab: 2, meeting: 3 };
    const map = new Map();
    for (const g of draft.groups) {
        if (!g.slots.length && !g.dates.length) continue;
        // Open University: hours alone say nothing until the booklet tells which weeks have a meeting.
        if (!g.dates.length && draft.meetingWeeks && !needsGroup(draft)) continue;
        if (!map.has(g.label)) map.set(g.label, { label: g.label, kind: g.kind, options: [] });
        map.get(g.label).options.push(g);
    }
    return sortBy([...map.values()], c => order[c.kind] ?? 9)
        .map(c => ({ ...c, options: sortBy(c.options, g => g.code) }));
}

// ------------------------------------------------------------------ topics → units

const MAX_UNITS = 40;

function shortTitle(s) {
    let t = clean(s).replace(/^[\s:.\-–•*●]+/, '').replace(/[\s:;,\-–]+$/, '');
    if (t.length > 90) {
        const cut = t.slice(0, 90);
        const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf(': '), cut.lastIndexOf('; '));
        t = stop > 15 ? cut.slice(0, stop) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
    }
    return t.replace(/\.$/, '');
}

/** Spread n topics over the teaching weeks, in order. */
export function spreadTopics(titles, weeks) {
    const n = titles.length;
    return titles.map((title, i) => {
        const startWeek = Math.min(weeks, Math.floor((i * weeks) / n) + 1);
        return { title, startWeek, endWeek: Math.max(startWeek, Math.floor(((i + 1) * weeks) / n)) };
    });
}

/**
 * The "course content" text of an official syllabus → study units, without AI.
 * Returns { units, exact }: exact when the text itself names the weeks.
 */
export function topicsToUnits(content, weeks = 13) {
    const lines = String(content || '').split(/\r?\n/).map(l => l.replace(/\t/g, ' ').trim()).filter(Boolean);

    const byWeek = [];
    for (const [i, line] of lines.entries()) {
        const m = /^שבוע(?:ות)?\s*(?:מס['׳]?\s*)?(\d{1,2})(?:\s*(?:-|–|,|ו-?|עד)\s*(\d{1,2})(?!\d))?\s*[:.\-–)]?\s*(.*)$/.exec(clean(line));
        if (!m) continue;
        // "9,8" is how a right-to-left "8,9" is often typed.
        const [startWeek, endWeek] = [Number(m[1]), Number(m[2] || m[1])].sort((x, y) => x - y);
        const title = shortTitle(m[3] || lines[i + 1] || '');
        if (title && startWeek >= 1 && endWeek >= startWeek && endWeek <= 60) byWeek.push({ title, startWeek, endWeek });
    }
    if (byWeek.length >= 3) return { units: byWeek.slice(0, MAX_UNITS), exact: true };

    const numbered = lines.map(l => /^\(?\d{1,2}\s*[.)\-–]\s*(\S.*)$/.exec(l)?.[1]).filter(Boolean);
    let topics = numbered.length >= 3 ? numbered : [];
    if (!topics.length && lines.length >= 3) {
        const short = lines.filter(l => l.length <= 160);
        if (short.length >= lines.length * 0.8) topics = short;
    }
    if (!topics.length && lines.length === 1) {
        const parts = lines[0].replace(/\.$/, '').split(/[,;]\s*/);
        if (parts.length >= 5 && parts.every(p => p.length <= 60 && !/\. /.test(p))) topics = parts;
    }
    const titles = topics.map(shortTitle).filter(t => t.length > 1).slice(0, MAX_UNITS);
    return { units: titles.length >= 3 ? spreadTopics(titles, weeks) : [], exact: false };
}

// ------------------------------------------------------------------ Hebrew University

const msToTime = ms => {
    if (typeof ms !== 'number' || ms < 0) return '';
    const min = Math.round(ms / 60000);
    return `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
};
const roomText = room => (room ? [he(room.name), he(room.building?.name)].filter(Boolean).join(', ') : '');
const MOED = { 1: 'א', 2: 'ב', 3: 'ג' };

export function hujiResults(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).filter(c => c?.code && !seen.has(c.code) && seen.add(c.code)).map(c => ({
        institution: 'huji', code: String(c.code), name: he(c.name), sub: [he(c.departmentName), he(c.coursePeriodName)].filter(Boolean).join(' · '),
        credits: c.academicPoints ?? null, period: c.coursePeriod ?? null,
    }));
}

/** 1 = semester A, 2 = B, 3 = A or B, anything else (annual, unknown) fits both. */
export const hujiInTerm = (period, term) => !(period === 1 || period === 2) || period === (term === 'b' ? 2 : 1);

/** Degree years with their mandatory and elective courses: [{ year, title, mandatory, courses }] */
export function hujiDegree(thresholds, term) {
    return sortBy((Array.isArray(thresholds) ? thresholds : []).filter(t => !t.notIncludeInShnaton).map(t => ({
        year: t.fromToAcademicYear?.[0] || t.displayAcademicYear || 1,
        years: t.fromToAcademicYear || [],
        title: he(t.subChapter),
        mandatory: !!t.isMandatory,
        courses: hujiResults(t.courses).filter(c => hujiInTerm(c.period, term)),
    })).filter(t => t.courses.length), t => t.year * 2 + (t.mandatory ? 0 : 1));
}

/** @param official  the semester's dates; a course may begin later (a lab that opens in week 5) */
export function hujiDraft({ course, groups, assignments, syllabus }, { year, term }, official = null) {
    const c = Array.isArray(course) ? course[0] : course;
    if (!c?.code) return null;
    const period = term === 'b' ? 2 : 1;
    const inTerm = p => !(p === 1 || p === 2) || p === period;
    const rawGroups = Array.isArray(groups) ? groups : groups?.[c.id] || Object.values(groups || {})[0] || [];

    const outGroups = rawGroups.filter(g => inTerm(g.period)).map(g => {
        const sessions = (g.studySessions || []).filter(s => inTerm(s.period));
        const label = he(g.studySessionTypeName).replace(/^שעור/, 'שיעור') || 'מפגש';
        const slots = [];
        for (const s of sessions) {
            const slot = { day: s.dayOfWeek, time: msToTime(s.startTime), endTime: msToTime(s.endTime), location: roomText(s.room) };
            if (!slots.some(x => x.day === slot.day && x.time === slot.time)) slots.push(slot);
        }
        return {
            id: `g${g.id}`, kind: kindOf(label), label, code: String(g.code || ''),
            teachers: [...new Set(sessions.flatMap(s => (s.teachers || []).map(t => clean(`${he(t.title)} ${he(t.name)}`))))].join(', '),
            slots,
            dates: sortBy(sessions.flatMap(s => (s.studySessionSchedules || []).map(x => ({
                date: String(x.date || '').slice(0, 10),
                time: msToTime(x.startTime ?? s.startTime), endTime: msToTime(x.endTime ?? s.endTime),
                location: x.isOnline ? 'מקוון' : roomText(x.room || s.room),
            }))).filter(d => isValidISODate(d.date)), d => `${d.date} ${d.time}`),
        };
    });

    const allDates = outGroups.flatMap(g => g.dates.map(d => d.date)).sort();
    const taught = allDates.length ? { startDate: startOfWeek(allDates[0]), endDate: allDates.at(-1) } : null;
    const semester = official || taught;

    const exams = [], dated = [], notes = [];
    let examWeight = null;
    for (const a of (Array.isArray(assignments) ? assignments : []).filter(a => inTerm(a.period))) {
        const def = a.assignmentDefinition || {};
        const typeCode = String(def.assignmentType?.code ?? '');
        const title = he(def.name) || 'מטלה';
        if (typeCode === '0' && a.weight) examWeight = Math.min(100, (examWeight || 0) + Number(a.weight));
        for (const s of (a.schedules || []).filter(s => inTerm(s.period))) {
            const date = String(s.startTime || '').slice(0, 10);
            if (!isValidISODate(date)) continue;
            const time = String(s.startTime).slice(11, 16);
            const endTime = String(s.endTime || '').slice(11, 16);
            const isExam = typeCode === '0' || typeCode === '1' || /מבחן|בחינה|בוחן/.test(title);
            const room = (s.rooms || []).length === 1 ? roomText(s.rooms[0]) : '';
            if (isExam) exams.push({ title: typeCode === '0' ? 'בחינה סופית' : title, date, time, endTime, moed: typeCode === '0' ? MOED[s.moed] || '' : '', location: room });
            else dated.push({ title, date, time: time === '00:00' ? '' : time, points: 0, mandatory: false });
        }
    }

    const span = taught || semester;
    const weeks = span ? Math.min(20, Math.floor(diffDays(startOfWeek(span.startDate), span.endDate) / 7) + 1) : 13;
    const late = taught && official ? Math.max(0, Math.floor(diffDays(startOfWeek(official.startDate), taught.startDate) / 7)) : 0;
    const { units, exact } = topicsToUnits(syllabus?.courseContent?.he || '', weeks);
    for (const u of units) { u.startWeek += late; u.endWeek += late; }
    if (late) notes.push(`הקורס מתחיל בשבוע ${late + 1} של הסמסטר`);
    if (units.length && !exact) notes.push('חלוקת הנושאים לשבועות משוערת');
    if (!units.length) notes.push('בסילבוס הרשמי אין רשימת נושאים מסודרת');
    if (!outGroups.length) notes.push('לא פורסמה מערכת שעות לסמסטר הזה');
    const homework = (syllabus?.grades || []).find(g => /תרגיל|מטלות|עבודות/.test(he(g.name)) && g.weight);
    if (homework && !dated.length) notes.push(`${he(homework.name)} שווים ${homework.weight}% מהציון, והתאריכים מתפרסמים במודל`);

    return {
        institution: 'huji', code: String(c.code), name: he(c.name), credits: c.academicPoints ?? null,
        instructor: '', examWeight, semesterName: he(c.coursePeriodName), semester,
        groups: outGroups, units, meetings: [], assignments: dated, exams: sortBy(exams, e => e.date),
        links: [{ title: 'הקורס בשנתון', url: `https://shnaton.huji.ac.il/course/${c.code}/${year}`, icon: 'globe' }], notes, weekly: false,
    };
}

// ------------------------------------------------------------------ shared by the JSON catalogs

const dmy = s => {
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(String(s || '').trim());
    const iso = m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : '';
    return isValidISODate(iso) ? iso : '';
};
const range = s => {
    const m = /(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/.exec(String(s || ''));
    if (!m) return { time: '', endTime: '' };
    const [a, b] = [m[1].padStart(5, '0'), m[2].padStart(5, '0')];
    return a <= b ? { time: a, endTime: b } : { time: b, endTime: a };
};

function searchList(entries, query, limit) {
    const words = clean(query).toLowerCase().split(' ').filter(Boolean);
    const digits = String(query).replace(/\D/g, '');
    if (!words.length) return [];
    const score = e => {
        if (digits.length >= 3 && e.code.includes(digits)) return e.code.endsWith(digits) || e.code.startsWith(digits) ? 0 : 1;
        const name = e.name.toLowerCase();
        if (!words.every(w => name.includes(w))) return -1;
        return name === words.join(' ') ? 0 : name.startsWith(words[0]) ? 1 : 2;
    };
    return sortBy(entries.map(e => ({ e, s: score(e) })).filter(x => x.s >= 0), x => `${x.s}${String(x.e.name.length).padStart(3, '0')}`)
        .slice(0, limit).map(x => x.e);
}

// ------------------------------------------------------------------ Tel Aviv University

export function tauSearch(data, query, limit = 30) {
    return searchList(Object.entries(data).map(([code, c]) => ({ institution: 'tau', code, name: clean(c.name), sub: clean(c.faculty) })), query, limit);
}

export function tauDraft(data, code, semester) {
    const key = Object.keys(data).find(k => sameCode(k, code));
    const c = key && data[key];
    if (!c) return null;
    const groups = (c.groups || []).map(g => {
        const label = clean(g.lessons?.find(l => l.type)?.type) || 'שיעור';
        return {
            id: `g${key}-${g.group}`, kind: kindOf(label), label, code: String(g.group || ''), teachers: clean(g.lecturer),
            slots: (g.lessons || []).filter(l => l.day in DAY_LETTERS && range(l.time).time).map(l => ({
                day: DAY_LETTERS[l.day], ...range(l.time), location: [clean(l.building), clean(l.room)].filter(Boolean).join(' '),
            })),
            dates: [],
        };
    });
    const exams = (c.exams || []).map(e => ({
        title: clean(e.type) || 'בחינה', date: dmy(e.date), time: isValidTime(e.hour) ? e.hour.padStart(5, '0') : '',
        moed: ['א', 'ב', 'ג'].includes(e.moed) && /סופית/.test(e.type || '') ? e.moed : '',
    })).filter(e => e.date);
    return {
        institution: 'tau', code: key, name: clean(c.name), credits: null, instructor: '', examWeight: null,
        semesterName: '', semester, groups, units: [], meetings: [], assignments: [], exams,
        links: [], notes: ['אין נושאי לימוד במקור הזה. אפשר להעלות את הסילבוס ולהשלים אותם'], weekly: true,
    };
}

// ------------------------------------------------------------------ Technion

export function technionSearch(list, query, limit = 30) {
    return searchList(list.map(c => ({
        institution: 'technion', code: String(c.general['מספר מקצוע']), name: clean(c.general['שם מקצוע']), sub: clean(c.general['פקולטה']),
        credits: Number(c.general['נקודות']) || null,
    })), query, limit);
}

/** The published range includes the exam period; teaching is at most 14 weeks and ends before the
 *  exams start in earnest (a few short courses examine mid-semester, so the earliest dates don't count). */
export function technionTeaching(list, semester) {
    if (!semester) return null;
    const exams = list.map(c => dmy(c.general['מועד א'])).filter(d => d > semester.startDate).sort();
    const firstExam = exams[Math.floor(exams.length * 0.05)];
    const candidates = [semester.endDate, addDays(semester.startDate, 14 * 7 - 1), firstExam && addDays(firstExam, -1)].filter(Boolean);
    return { startDate: semester.startDate, endDate: candidates.sort()[0] };
}

export function technionDraft(list, code, semester) {
    const c = list.find(x => sameCode(x.general['מספר מקצוע'], code));
    if (!c) return null;
    const g = c.general;
    const byLesson = new Map();
    for (const r of c.schedule || []) {
        const label = clean(r['סוג']) || 'הרצאה';
        const num = String(r['מס.'] ?? r['קבוצה'] ?? '');
        const id = `g${label}-${num}`;
        const day = HEBREW_DAYS.indexOf(clean(r['יום']));
        const t = range(r['שעה']);
        if (!byLesson.has(id)) byLesson.set(id, { id, kind: kindOf(label), label, code: num, teachers: clean(r['מרצה/מתרגל']), slots: [], dates: [] });
        const group = byLesson.get(id);
        if (day >= 0 && t.time && !group.slots.some(s => s.day === day && s.time === t.time)) {
            group.slots.push({ day, ...t, location: [clean(r['בניין']), clean(r['חדר'])].filter(Boolean).join(' ') });
        }
    }
    const exams = [];
    for (const [key, title, moed] of [['מועד א', 'בחינה סופית', 'א'], ['מועד ב', 'בחינה סופית', 'ב'], ['מועד ג', 'בחינה סופית', 'ג'],
        ['בוחן מועד א', 'בוחן', ''], ['בוחן מועד ב', 'בוחן (מועד ב)', ''], ['בוחן מועד ג', 'בוחן (מועד ג)', '']]) {
        const date = dmy(g[key]);
        if (date) exams.push({ title, date, ...range(g[key]), moed });
    }
    const weeks = semester ? Math.floor(diffDays(startOfWeek(semester.startDate), semester.endDate) / 7) + 1 : 13;
    const topics = clean(g['סילבוס']).split(/[.,;]\s+/).map(shortTitle).filter(t => t.length > 2 && t.length <= 90);
    const units = topics.length >= 4 ? spreadTopics(topics.slice(0, MAX_UNITS), weeks) : [];
    const notes = units.length ? ['חלוקת הנושאים לשבועות משוערת'] : [];
    if (g['הערות']) notes.push(clean(g['הערות']).slice(0, 200));
    return {
        institution: 'technion', code: String(g['מספר מקצוע']), name: clean(g['שם מקצוע']), credits: Number(g['נקודות']) || null,
        instructor: clean(g['אחראים']), examWeight: null, semesterName: '', semester,
        groups: [...byLesson.values()], units, meetings: [], assignments: [], exams, links: [], notes, weekly: true,
    };
}

// ------------------------------------------------------------------ Open University

const decode = s => clean(String(s).replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));

/** Search-results table → [{ code, name, group, center, style, days, hours }] */
export function openuRows(page) {
    const rows = [];
    for (const m of String(page).matchAll(/<tr CourseID='(\d+)'[^>]*>([\s\S]*?)<\/tr>/g)) {
        const cells = [...m[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => decode(x[1]));
        if (cells.length < 11) continue;
        rows.push({ code: m[1], name: cells[3], center: cells[5], group: cells[6], style: cells[7], days: cells[9], hours: cells[10] });
    }
    return rows;
}

export function openuResults(page) {
    const map = new Map();
    for (const r of openuRows(page)) if (!map.has(r.code)) map.set(r.code, { institution: 'openu', code: r.code, name: r.name, sub: '' });
    return [...map.values()];
}

/**
 * The public catalog has a course's name, credits and chapters, but no dates: the weekly schedule,
 * assignments and meetings are only in the course booklet (js/core/booklet.js), so `needsBooklet`.
 * @param community  matching files from the community catalog: [{ entry, course }]
 */
export function openuDraft(coursePage, code, semester, community = [], groupsPage = '') {
    const page = String(coursePage || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
    const title = /<h1[^>]*id="course_title"[^>]*>([\s\S]*?)<\/h1>/i.exec(page)?.[1]
        || [...page.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map(m => m[1]).find(t => decode(t).startsWith(String(code))) || '';
    const name = decode(title.replace(/<span[\s\S]*?<\/span>/gi, '')).replace(/^\d+\s*/, '') || community[0]?.course.name || '';
    if (!name) return null;
    const credits = Number(/(\d+)\s*נקודות זכות/.exec(decode(page))?.[1]) || null;
    const topics = openuTopics(page);
    const weeks = semester ? Math.max(1, Math.floor(diffDays(startOfWeek(semester.startDate), semester.endDate) / 7) + 1) : 14;
    const full = community[0]?.course;
    const pick = kind => (full?.[kind] || []).map(({ id, ...item }) => item);
    const units = full?.units?.length ? pick('units') : topics.length >= 3 ? spreadTopics(topics, weeks) : [];
    return {
        institution: 'openu', code: String(code), name, credits, instructor: '', examWeight: null, semesterName: '', semester,
        minRequiredPoints: full?.minRequiredPoints ?? null,
        meetingWeeks: [],
        groups: [...community.filter(c => c.course.meetings?.length).map(({ entry, course }) => ({
            id: entry.id, kind: 'meeting', label: 'קבוצת לימוד', itemTitle: 'מפגש', ask: true, code: entry.group || '', teachers: entry.instructor || '', when: entry.time || '',
            slots: [], dates: course.meetings.map(m => ({ date: m.date, time: m.time || '', endTime: m.endTime || '', location: m.location || '' })),
        })), ...openuGroups(groupsPage, code).filter(g => !community.some(c => String(c.entry.group || '').split('-').at(-1) === g.code))],
        units, meetings: [], assignments: pick('assignments'), exams: pick('exams'),
        links: [{ title: 'אתר הקורס בקטלוג', url: `https://www.openu.ac.il/courses/${code}.htm`, icon: 'globe' }],
        notes: full ? ['לוח הזמנים והמטלות הגיעו ממאגר הקורסים של סמי. כדאי להשוות ללוח הזמנים שבאתר הקורס'] : units.length ? ['חלוקת הנושאים לשבועות משוערת, עד שתצורף חוברת הקורס'] : [],
        weekly: false, needsBooklet: !full?.assignments?.length,
    };
}

/** Study groups open for registration: day, hours and place, without dates. */
export function openuGroups(groupsPage, code) {
    return openuRows(groupsPage).filter(r => r.code === String(code)).map((r, i) => {
        const t = range(r.hours);
        return {
            id: `g${code}-${i}`, kind: 'meeting', label: 'קבוצת לימוד', itemTitle: 'מפגש', ask: true, code: r.group, teachers: '',
            place: [r.center, r.style && r.style !== 'רגילה' && `הנחיה ${r.style}`].filter(Boolean).join(', '), extra: /מוגבר/.test(r.style),
            slots: t.time ? r.days.split(/[\s,]+/).filter(d => d in DAY_LETTERS).map(d => ({ day: DAY_LETTERS[d], ...t, location: r.center })) : [],
            dates: [],
        };
    });
}

/** Two page layouts: a chapters table (old site) and headings with lists (new site). */
export function openuTopics(page) {
    const head = /<h[2-4][^>]*>(?:(?!<\/h)[\s\S])*?(?:נושאי הלימוד|נושאי הקורס|פרקי הספר|פרקי הקורס|פרקי הלימוד|תוכן הקורס|יחידות הלימוד)(?:(?!<\/h)[\s\S])*?<\/h[2-4]>/.exec(page);
    if (!head) return [];
    const rest = page.slice(head.index + head[0].length);
    const end = rest.search(/<h[1-4][\s>]|<hr|<!--end content|_{10}/);
    const scope = end >= 0 ? rest.slice(0, end) : rest.slice(0, 12000);
    const rows = [...scope.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => decode([...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].at(-1)?.[1] || ''));
    const items = [...scope.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(m => decode(m[1]));
    const prose = decode(scope).split(/;\s*/);
    const topics = rows.length >= 3 ? rows : items.length >= 3 ? items : prose.length >= 4 ? prose : [];
    return topics.map(shortTitle).filter(t => t.length > 2).slice(0, MAX_UNITS);
}

// ------------------------------------------------------------------ draft → course

/**
 * @param draft        see the top of this file
 * @param picked       ids of the chosen groups
 * @param appSemester  the student's semester; used when the source has no dates
 */
export function draftToCourse(draft, picked = [], appSemester = null) {
    const own = draft.semester || (draft.statedStart && appSemester ? { ...appSemester, startDate: draft.statedStart } : null);
    const sem = own || (appSemester?.startDate ? appSemester : null);
    const groups = draft.groups.filter(g => picked.includes(g.id));
    const meetings = [...draft.meetings];
    const byLabel = new Map();
    const itemTitle = g => g.itemTitle || g.label;
    for (const g of groups) {
        const dates = g.dates.length ? g.dates : draft.meetingWeeks ? groupMeetings(draft.meetingWeeks, g).dates : draft.weekly && sem ? g.slots.flatMap(s => expandWeekly(s, sem.startDate, sem.endDate)) : [];
        byLabel.set(itemTitle(g), [...(byLabel.get(itemTitle(g)) || []), ...dates.map(d => ({ ...d, type: g.kind }))]);
    }
    for (const [label, dates] of byLabel) {
        sortBy(dates, d => `${d.date} ${d.time}`).forEach((d, i) => meetings.push({ title: `${label} ${i + 1}`, ...d }));
    }
    if (!byLabel.has('מפגש')) groupMeetings(draft.meetingWeeks).dates.forEach((d, i) => meetings.push({ title: `מפגש ${i + 1}`, type: 'meeting', ...d }));
    const lead = groups.find(g => g.kind === 'lecture');
    return {
        name: draft.name,
        ...(draft.emoji ? { emoji: draft.emoji } : {}),
        code: draft.code,
        instructor: draft.instructor || lead?.teachers || groups.find(g => g.itemTitle)?.teachers || '',
        credits: draft.credits,
        institution: draft.institution || '',
        time: groups.filter(g => g.slots.length || g.when).map(g => g.when || `${g.label}: ${g.slots.map(slotText).join(', ')}`).join(' | '),
        minRequiredPoints: draft.minRequiredPoints ?? null,
        grading: { examWeight: draft.examWeight },
        semesterStart: own && appSemester && own.startDate !== appSemester.startDate ? own.startDate : '',
        units: draft.units,
        meetings: sortBy(meetings, m => `${m.date} ${m.time}`),
        assignments: sortBy(draft.assignments, a => a.date || '9'),
        exams: draft.exams,
        links: draft.links,
    };
}

// ------------------------------------------------------------------ completing an existing course

const sameTitle = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

/**
 * What `incoming` adds to `course` without touching anything the student already has.
 * `replaceUnits` swaps the topic list, for a real schedule that replaces an estimated one.
 */
export function courseAdditions(course, incoming, { replaceUnits = false } = {}) {
    const fields = {};
    for (const k of ['code', 'instructor', 'time', 'credits', 'minRequiredPoints']) if (!course[k] && incoming[k]) fields[k] = incoming[k];
    if (course.grading?.examWeight == null && incoming.grading?.examWeight != null) fields.grading = { examWeight: incoming.grading.examWeight };
    const known = { units: course.units, meetings: course.meetings, assignments: course.assignments, exams: course.exams, links: course.links };
    const same = (x, a) => sameTitle(x.title, a.title) || (!!assignmentKey(a.title) && assignmentKey(x.title) === assignmentKey(a.title));
    const units = known.units.length && !replaceUnits ? [] : incoming.units || [];
    // Units are numbered from the course's own first week.
    if (units.length && (course.semesterStart || '') !== (incoming.semesterStart || '')) fields.semesterStart = incoming.semesterStart || '';
    return {
        fields,
        units,
        /** Dates and points for assignments the student has without them: [{ id, date?, points? }] */
        filled: known.assignments.flatMap(x => {
            const a = (incoming.assignments || []).find(i => same(x, i));
            const add = { ...(a && !x.date && a.date ? { date: a.date } : {}), ...(a && !x.points && a.points ? { points: a.points } : {}) };
            return Object.keys(add).length ? [{ id: x.id, ...add }] : [];
        }),
        /** Assignments whose date differs from the student's; reported, never changed silently. */
        moved: known.assignments.flatMap(x => {
            const a = (incoming.assignments || []).find(i => same(x, i));
            return a?.date && x.date && a.date !== x.date ? [{ id: x.id, title: x.title, from: x.date, to: a.date }] : [];
        }),
        meetings: (incoming.meetings || []).filter(m => !known.meetings.some(x => x.date === m.date && (!m.time || !x.time || x.time === m.time))),
        assignments: (incoming.assignments || []).filter(a => !known.assignments.some(x => same(x, a))),
        exams: (incoming.exams || []).filter(e => !known.exams.some(x => (e.date && x.date === e.date) || (e.moed && x.moed === e.moed))),
        links: (incoming.links || []).filter(l => !known.links.some(x => x.url === l.url)),
    };
}

/** "תשפ״ז" for 2027 (the Hebrew year most of an academic year falls in). */
export function hebrewYear(year) {
    const n = (year + 3760) % 1000;
    const rest = n % 100;
    const letters = rest === 15 ? 'טו' : rest === 16 ? 'טז' : ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'][Math.floor(rest / 10)] + ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'][rest % 10];
    const all = ['', 'ק', 'ר', 'ש', 'ת', 'תק', 'תר', 'תש', 'תת', 'תתק'][Math.floor(n / 100)] + letters;
    return all.length > 1 ? `${all.slice(0, -1)}״${all.slice(-1)}` : all;
}
