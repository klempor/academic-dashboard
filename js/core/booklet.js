// Open University course booklets (חוברת הקורס): the weekly schedule, assignments with their
// weights and deadlines, and the points needed for the exam. The booklets follow one template, so
// they are read exactly, on the device, without AI. Pure functions; js/services/documents.js
// supplies the text and the table lines.

import { addDays, diffDays, isValidISODate, startOfWeek } from './dates.js';
import { sortBy } from './util.js';
import { ASSIGNMENT, assignmentKind } from './lookup.js';
import { pdfItemsToText } from './syllabus.js';

const pad = n => String(n).padStart(2, '0');

// ------------------------------------------------------------------ table lines → cells

/** Straight lines drawn on a PDF page, as { x0, y0, x1, y1 }. `list` is pdf.js 4's operator list. */
export function pageRules(list, OPS) {
    const rules = [];
    const stack = [];
    let m = [1, 0, 0, 1, 0, 0];
    const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    const at = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    const add = (p, q) => {
        const r = { x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]) };
        const w = r.x1 - r.x0, h = r.y1 - r.y0;
        if (w < 3 || h < 3) rules.push(r);
        else { // an outlined or shaded box: its four sides
            rules.push({ ...r, y1: r.y0 }, { ...r, y0: r.y1 }, { ...r, x1: r.x0 }, { ...r, x0: r.x1 });
        }
    };
    list.fnArray.forEach((fn, i) => {
        const args = list.argsArray[i];
        if (fn === OPS.save) stack.push(m);
        else if (fn === OPS.restore) m = stack.pop() || m;
        else if (fn === OPS.transform) m = mul(m, args);
        else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (Array.isArray(args?.[0])) m = mul(m, args[0]); }
        else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
        else if (fn === OPS.constructPath && Array.isArray(args?.[0])) {
            const [ops, c] = args;
            let k = 0, pen = null;
            for (const op of ops) {
                if (op === OPS.rectangle) { add(at(c[k], c[k + 1]), at(c[k] + c[k + 2], c[k + 1] + c[k + 3])); k += 4; }
                else if (op === OPS.moveTo) { pen = at(c[k], c[k + 1]); k += 2; }
                else if (op === OPS.lineTo) { const to = at(c[k], c[k + 1]); if (pen && (Math.abs(to[0] - pen[0]) < 3 || Math.abs(to[1] - pen[1]) < 3)) add(pen, to); pen = to; k += 2; }
                else if (op === OPS.curveTo) k += 6;
                else if (op === OPS.curveTo2 || op === OPS.curveTo3) k += 4;
            }
        }
    });
    return rules;
}

function cluster(values, gap = 4) {
    const out = [];
    for (const v of [...values].sort((a, b) => a - b)) {
        if (out.length && v - out.at(-1) <= gap) continue;
        out.push(v);
    }
    return out;
}

/** Text items + lines of one page → table rows, top to bottom, each a list of cells from right to left. */
export function tableRows(items, rules) {
    const across = rules.filter(r => r.y1 - r.y0 < 3 && r.x1 - r.x0 >= 10);
    const down = rules.filter(r => r.x1 - r.x0 < 3 && r.y1 - r.y0 >= 6);
    if (!across.length || !down.length) return [];
    const left = Math.min(...down.map(r => r.x0)), right = Math.max(...down.map(r => r.x1));
    const ys = cluster(across.map(r => r.y0)).filter(y => {
        const width = across.filter(r => Math.abs(r.y0 - y) <= 4).reduce((n, r) => n + r.x1 - r.x0, 0);
        return width >= (right - left) * 0.5;
    }).reverse();
    const rows = [];
    for (let i = 0; i + 1 < ys.length; i++) {
        const [top, bottom] = [ys[i], ys[i + 1]];
        const mid = (top + bottom) / 2;
        const xs = cluster(down.filter(r => r.y0 - 3 <= mid && r.y1 + 3 >= mid).map(r => r.x0));
        if (xs.length < 3) continue;
        const inRow = items.filter(it => it.str?.trim() && it.transform[5] < top + 1 && it.transform[5] >= bottom - 1);
        const cells = [];
        for (let k = xs.length - 2; k >= 0; k--) {
            cells.push(pdfItemsToText(inRow.filter(it => { const x = it.transform[4] + (it.width || 0) / 2; return x >= xs[k] && x < xs[k + 1]; })));
        }
        if (cells.some(Boolean)) rows.push(cells);
    }
    return rows;
}

/** Rows of a table pasted from a web page or read from Word: cells split by tabs or " | ". */
export const textRows = text => String(text || '').split(/\r?\n/).map(l => l.split(/\t| \| /).map(c => c.trim())).filter(r => r.length >= 3);

// ------------------------------------------------------------------ small readers

const tidy = s => String(s ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[״“”„]|''/g, '"').replace(/[׳’‘]/g, "'");
const flat = s => tidy(s).replace(/\s+/g, ' ').trim();

/** Dates in a piece of text, in order. Also reads the shuffled "08.2022.14" some PDFs produce. */
export function readDates(text, yearFor = () => 0) {
    const out = [];
    const push = (y, m, d) => {
        const year = y ? (y < 100 ? 2000 + y : y) : yearFor(m);
        const iso = year ? `${year}-${pad(m)}-${pad(d)}` : '';
        if (isValidISODate(iso)) out.push(iso);
    };
    const re = /(?<![\d.])(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[./](\d{4})[./](\d{1,2})|(\d{1,2})\s?[./]\s?(\d{1,2})(?:\s?[./]\s?(\d{4}|\d{2}))?)(?!\d)/g;
    for (const m of tidy(text).matchAll(re)) {
        if (m[1]) push(+m[1], +m[2], +m[3]);
        else if (m[4]) push(+m[5], +m[4], +m[6]);
        else push(+m[9] || 0, +m[8], +m[7]);
    }
    return out;
}

const keyOf = (kind, num) => `${kind}${Number(num)}`;

/** "2-1" is how a right-to-left "1–2" comes out of a PDF. */
const fixRanges = s => s.replace(/(?<![\d.]|\d\s?[-–]\s?)(\d{1,2})\s?[-–]\s?(\d{1,2})(?![\d.]|\s?[-–]\s?\d)/g, (m, a, b) => (+a > +b ? `${b}–${a}` : `${a}–${b}`));

const topicTitle = s => fixRanges(flat(s.replace(/ \| /g, ' ')))
    .replace(/(?:^|\s+)בספר\s*[–-]\s*/, ' · בספר: ').replace(/\s*[–-]\s*$/, '').replace(/\s+([.,:;)])/g, '$1').replace(/^[·\s]+/, '').slice(0, 160);

// ------------------------------------------------------------------ the weekly schedule

function headerRoles(cells) {
    const roles = cells.map(c => {
        const h = flat(c);
        if (/תאריכי/.test(h)) return 'dates';
        if (/אחרון|למשלוח|הגשה|להגיש/.test(h)) return 'due';
        if (/מפגש|מנחים/.test(h)) return 'meet';
        if (/ממ"?[ןנח]|מטל[הו]|אופ"?ל/.test(h)) return 'due';
        if (/יחיד|פרק|נוש|חומר|תוכן|תכנים/.test(h)) return 'topic';
        if (/שבוע/.test(h)) return 'week';
        return '';
    });
    return roles.includes('topic') && (roles.includes('week') || roles.includes('dates')) && (roles.includes('due') || roles.includes('meet')) ? roles : null;
}

/** Assignments named in one cell, each with the date written next to it. */
function dueIn(cell, yearFor) {
    const text = tidy(cell);
    const marks = [...text.matchAll(ASSIGNMENT)];
    const dates = readDates(marks.reduceRight((s, m) => s.slice(0, m.index) + ' '.repeat(m[0].length) + s.slice(m.index + m[0].length), text), yearFor);
    return marks.map((m, i) => ({ kind: assignmentKind(m[1]), num: m[2], date: dates[marks.length === dates.length ? i : dates.length === 1 ? 0 : -1] || '' }));
}

export function parseSchedule(rows, yearFor) {
    const weeks = [], due = [];
    let roles = null;
    for (const cells of rows) {
        const head = headerRoles(cells);
        if (head) { roles = head; continue; }
        if (!roles || cells.length !== roles.length) continue;
        const of = role => cells.filter((_, i) => roles[i] === role).join('\n');
        const span = readDates(of('dates'), yearFor).sort();
        const num = Number(/^\D{0,3}(\d{1,2})(?!\s?[./]?\d)/.exec(flat(of('week')))?.[1]) || null;
        if (!span.length && !num) continue;
        weeks.push({ num, start: span[0] || '', end: span.at(-1) || '', topic: topicTitle(of('topic')), meeting: /מפגש|\d/.test(flat(of('meet'))) });
        due.push(...cells.flatMap((c, i) => (roles[i] === 'due' ? dueIn(c, yearFor) : [])));
    }
    return { weeks, due };
}

// ------------------------------------------------------------------ the assignment pages

const HEADER = /^[ \t]*(?:מטלת\s+(מנ?חה|מחשב|אופ"?ל)[^\n\d]{0,20}(\d{1,2})|(ממ"?ן|ממ"?ח|מטלת אופ"?ל|מטלה)\s+(\d{1,2}))[ \t]*(?:\([^\n)]*\))?[ \t]*$/gm;

/** Every assignment page opens with the same lines: material, number of questions, weight, deadline. */
export function parseAssignments(text, yearFor) {
    const found = new Map();
    const heads = [...text.matchAll(HEADER)];
    heads.forEach((m, i) => {
        const block = text.slice(m.index + m[0].length, Math.min(heads[i + 1]?.index ?? Infinity, m.index + 900));
        const when = /מועד[^\n:|]{0,40}:?[ \t]*([^\n|א-ת]*\d[^\n|א-ת]*)/.exec(block);
        const weight = /משקל[^\n:|]{0,14}:?[ \t]*(\d{1,3})[^\n|]*/.exec(block);
        if (!when && !weight) return;
        const kind = m[1] ? (m[1].startsWith('מחשב') ? 'ממ"ח' : m[1].startsWith('אופ') ? 'מטלת אופ"ל' : 'ממ"ן') : assignmentKind(m[3]);
        const num = m[2] || m[4];
        const key = keyOf(kind, num);
        if (found.has(key)) return;
        found.set(key, { kind, num, date: (when && readDates(when[1], yearFor)[0]) || '', points: weight ? Number(weight[1]) : 0, mandatory: !!weight && /חובה/.test(weight[0]) });
    });
    return [...found.values()];
}

/** Points of submitted assignments needed before the exam: "20 נקודות לפחות". */
function requiredPoints(text) {
    const count = new Map();
    for (const line of text.split('\n')) {
        if (/ציון/.test(line) || !/מטלות|משקל|צביר|צבר/.test(line) || !/לפחות|מינ?ימ|מיימ/.test(line)) continue;
        for (const m of line.matchAll(/(\d{1,2})\s*נ?קודות/g)) count.set(+m[1], (count.get(+m[1]) || 0) + 1);
    }
    return sortBy([...count], ([n, c]) => -c * 100 + n)[0]?.[0] || null;
}

// ------------------------------------------------------------------ booklet → draft

/** @returns a draft (js/core/lookup.js), or null when this is not an Open University booklet */
export function parseBooklet({ text, rows = [] }) {
    const t = tidy(text);
    if (!/ממ"?[ןח]|מטלת\s+מנ?חה|האו?נ?יברסיטה\s+הפתוחה/.test(t)) return null;

    const sem = /(20\d\d)\s*([אבג])(?![א-ת])/.exec(t) || (m => m && [m[0], m[2], m[1]])(/(?<![א-ת])([אבג])\s?(20\d\d)/.exec(t));
    const term = sem ? { year: Number(sem[1]), term: { א: 'a', ב: 'b', ג: 'c' }[sem[2]] } : null;
    // An academic year's first semester starts in the previous calendar year.
    const yearFor = month => (term ? (term.term === 'a' && month >= 8 ? term.year - 1 : term.year) : 0);

    const { weeks, due } = parseSchedule([...rows, ...(rows.length ? [] : textRows(t))], yearFor);
    const pages = parseAssignments(t, yearFor);
    if (weeks.length < 4 && pages.filter(a => a.date).length < 2) return null;

    const days = weeks.flatMap(w => [w.start, w.end]).filter(Boolean).sort();
    const semester = days.length ? { startDate: startOfWeek(days[0]), endDate: days.at(-1) } : null;
    const weekOf = (date, fallback) => (semester && date ? Math.floor(diffDays(semester.startDate, date) / 7) + 1 : fallback);

    const units = [];
    weeks.forEach((w, i) => {
        if (w.topic.length < 2 || /^[*\d\s]+$/.test(w.topic)) return;
        const startWeek = weekOf(w.start, w.num || i + 1);
        const endWeek = Math.max(startWeek, weekOf(w.end, startWeek));
        const last = units.at(-1);
        if (last && last.title === w.topic) last.endWeek = Math.max(last.endWeek, endWeek);
        else units.push({ title: w.topic, startWeek, endWeek });
    });

    const notes = [];
    const all = new Map(pages.map(a => [keyOf(a.kind, a.num), a]));
    for (const d of due) {
        const known = all.get(keyOf(d.kind, d.num));
        if (!known) all.set(keyOf(d.kind, d.num), { ...d, points: 0, mandatory: false });
        else if (!known.date) known.date = d.date;
        // The booklets say that the date on the assignment itself is the binding one.
        else if (d.date && d.date !== known.date) notes.push(`${d.kind} ${d.num}: בטבלה ובדף המטלה כתובים תאריכים שונים. לקחתי את זה שבדף המטלה`);
    }
    const assignments = sortBy([...all.values()], a => `${a.date || '9'}${a.num}`)
        .map(a => ({ title: `${a.kind} ${a.num}`, date: a.date, time: '', points: a.points, mandatory: a.mandatory }));

    const course = /הקורס:?\s*(\d{5})\s*[-–]?\s*([^\n|]*)/.exec(t);
    const code = course?.[1] || /(?<!\d)(\d{5})\s*\/?\s*(?:[אבג]\s?20\d\d|20\d\d\s?[אבג])/.exec(t)?.[1] || /^\s*(\d{5})\s*$/m.exec(t.slice(0, 1500))?.[1] || '';
    // The booklet says in which weeks there is a meeting; the day and hour depend on the study group.
    const meetingWeeks = weeks.filter(w => w.meeting && w.start).map(w => ({ week: weekOf(w.start, w.num), start: w.start }));
    if (!units.length) notes.push('לא מצאתי בחוברת את טבלת השבועות');
    if (!assignments.length) notes.push('לא מצאתי בחוברת מטלות');
    const undated = assignments.filter(a => !a.date).map(a => a.title);
    if (undated.length) notes.push(`בלי תאריך בחוברת: ${undated.join(', ')}`);

    return {
        institution: 'openu', code, name: flat(course?.[2] || '') || (code ? `קורס ${code}` : 'קורס חדש'), credits: null, instructor: '', examWeight: null,
        minRequiredPoints: requiredPoints(t.slice(0, t.search(HEADER) < 0 ? 40000 : t.search(HEADER))),
        semesterName: '', semester, term, groups: [], meetingWeeks, units, meetings: [], assignments, exams: [], links: [], notes, weekly: false, booklet: true,
    };
}

/** Name, credits and links from the catalog; topics too when the booklet has no weekly table. */
export function mergeBooklet(booklet, catalog) {
    if (!catalog) return booklet;
    return {
        ...booklet, name: catalog.name || booklet.name, credits: catalog.credits ?? booklet.credits, links: catalog.links,
        semester: booklet.semester || catalog.semester, groups: catalog.groups || [], minRequiredPoints: booklet.minRequiredPoints ?? catalog.minRequiredPoints ?? null,
        units: booklet.units.length ? booklet.units : catalog.units,
    };
}

export const bookletIsOld = (booklet, today) => !!booklet.booklet && !!booklet.semester && addDays(booklet.semester.endDate, 14) < today;
