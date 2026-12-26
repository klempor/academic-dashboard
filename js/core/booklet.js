// Open University schedules, read on the device without AI:
//  - course booklets (חוברת הקורס), which follow one template: weekly table, assignments with
//    weights and deadlines, points needed for the exam;
//  - a schedule on its own: any table with weeks or deadlines, or a forum message with a line
//    per week or per assignment. Courses without a booklet publish only that.
// Pure functions; js/services/documents.js supplies the text and the table cells.

import { addDays, diffDays, isValidISODate, startOfWeek } from './dates.js';
import { sortBy } from './util.js';
import { ASSIGNMENT, assignmentKind } from './lookup.js';
import { MONTHS, cleanSource, pdfItemsToText } from './syllabus.js';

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
export const textRows = text => String(text || '').split(/\r?\n/, 5000).map(l => l.split(/\t| \| /).map(c => c.trim())).filter(r => r.length >= 3);

// ------------------------------------------------------------------ small readers

const HEBREW_MONTH = new RegExp(`(\\d{1,2})\\s*(?:[בל]-?\\s*)?(${MONTHS.join('|')})(?![א-ת])(?:\\s*,?\\s*(20\\d\\d))?`, 'g');
/** "5 בינואר 2027" → "5.1.2027" */
const numericMonths = s => s.replace(HEBREW_MONTH, (m, d, name, y) => `${d}.${MONTHS.findIndex(x => new RegExp(`^${x}$`).test(name)) + 1}${y ? `.${y}` : ''}`);
/** "3-8.11" → "3.11-8.11" */
const fullRanges = s => s.replace(/(?<![\d./:]|(?:ממ"?[ןח]|אופ"?ל|מטלה|שבוע|מפגש|פרק|יחידה|סעיף)\s*)(\d{1,2})\s?[-–]\s?(\d{1,2})([./]\d{1,2}(?:[./]\d{2,4})?)(?![\d./])/g, (m, a, b, rest) => (+a < +b ? `${a}${rest}-${b}${rest}` : m));

const tidy = s => String(s ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[״“”„]|''/g, '"').replace(/[׳’‘]/g, "'")
    .replace(/ממ[יו]{1,2}ן(?=\s*\d)/g, 'ממ"ן'); // how OCR often reads the quote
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

const HAS_DATE = /\d{1,2}\s?[./]\s?\d{1,2}(?!\d)|\d{4}-\d{2}-\d{2}/;

function headerRoles(cells) {
    if (cells.some(c => HAS_DATE.test(c)) || cells.filter(c => /\d/.test(c)).length > 1) return null;
    const roles = cells.map(c => {
        const h = flat(c);
        if (/אחרון|משלוח|הגש|להגיש/.test(h)) return 'due';
        if (/מפגש|מנחים/.test(h)) return 'meet';
        if (/משקל|נקודות|ניקוד/.test(h)) return 'weight';
        if (/תאריכי|^ה?תאריך|מתאריך|שבוע המתחיל/.test(h)) return 'dates';
        if (/ממ"?[ןנח]|מטל[הו]|אופ"?ל/.test(h)) return 'due';
        if (/יחיד|פרק|נוש|חומר|תוכן|תכנים/.test(h)) return 'topic';
        if (/שבוע/.test(h)) return 'week';
        return '';
    });
    const has = r => roles.includes(r);
    const weekly = (has('week') || has('dates')) && (has('topic') || has('due') || has('meet'));
    const list = has('due') && (has('weight') || has('topic') || has('dates') || roles.filter(r => r === 'due').length > 1);
    return weekly || list ? roles : null;
}

/** Column roles of a table without a heading row, from what most of its cells look like. */
function guessRoles(rows) {
    const width = rows[0]?.length;
    const same = rows.filter(r => r.length === width);
    if (same.length < 4) return null;
    const share = (i, test) => same.filter(r => test(flat(r[i]))).length / same.length;
    const roles = rows[0].map((_, i) => {
        if (share(i, c => HAS_DATE.test(c) && !new RegExp(ASSIGNMENT.source).test(c) && !/מפגש/.test(c)) > 0.6) return 'dates';
        if (share(i, c => /^(?:שבוע\s*)?\d{1,2}$/.test(c)) > 0.6) return 'week';
        if (share(i, c => new RegExp(ASSIGNMENT.source).test(c)) > 0.1) return 'due';
        if (share(i, c => /מפגש/.test(c)) > 0.1) return 'meet';
        return share(i, c => /[א-תA-Za-z]{3}/.test(c)) > 0.5 ? 'topic' : '';
    });
    return (roles.includes('dates') || roles.includes('week')) && roles.includes('topic') ? roles : null;
}

/** Assignments named in a piece of text, each with the date written next to it. */
function dueIn(cell, yearFor) {
    const text = tidy(cell);
    const marks = [...text.matchAll(ASSIGNMENT)];
    const dates = readDates(marks.reduceRight((s, m) => s.slice(0, m.index) + ' '.repeat(m[0].length) + s.slice(m.index + m[0].length), text), yearFor);
    return marks.map((m, i) => ({ kind: assignmentKind(m[1]), num: m[2], date: dates[marks.length === dates.length ? i : dates.length === 1 ? 0 : -1] || '' }));
}

/** A meeting's own date and hours, when the schedule states them. */
function meetingIn(text, yearFor) {
    const t = [...text.matchAll(/(?<!\d)(\d{1,2}):(\d{2})(?!\d)/g)].map(m => `${pad(m[1])}:${m[2]}`).slice(0, 2).sort();
    return { date: readDates(text, yearFor)[0] || '', time: t[0] || '', endTime: t[1] || '' };
}

const pointsIn = s => Number(/משקל[^\d\n]{0,12}(\d{1,2})|(?<![\d.])(\d{1,2})\s*(?:נק'|נקודות|נ"?ק(?![א-ת]))/.exec(s)?.slice(1).find(Boolean)) || 0;

export function parseSchedule(rows, yearFor) {
    const weeks = [], due = [];
    let roles = rows.some(headerRoles) ? null : guessRoles(rows);
    let head = [];
    for (const cells of rows) {
        const next = headerRoles(cells);
        if (next) { roles = next; head = cells; continue; }
        if (!roles || cells.length !== roles.length) continue;
        const of = role => cells.filter((_, i) => roles[i] === role).join('\n');
        // Under a column titled "ממ"ן", a cell may hold just the number.
        const dueText = cells.map((c, i) => {
            if (roles[i] !== 'due') return '';
            const kind = /ממ"?[ןח]|אופ"?ל|מטלה/.exec(tidy(head[i] || ''))?.[0];
            return kind && !new RegExp(ASSIGNMENT.source).test(tidy(c)) ? c.replace(/^\s*(\d{1,2})(?=\s*$|\s+[^./\d])/, `${kind} $1`) : c;
        }).filter(Boolean).join('\n');
        const weight = Number(/\d{1,3}/.exec(of('weight'))?.[0]) || pointsIn(tidy(dueText));
        due.push(...dueIn(numericMonths(dueText), yearFor).map(d => ({ ...d, points: weight })));

        const span = readDates(fullRanges(numericMonths(of('dates'))), yearFor).sort();
        const num = Number(/^\D{0,6}(\d{1,2})(?!\s?[./]?\d)/.exec(flat(of('week')))?.[1]) || null;
        if (!span.length && !num) continue;
        if (!roles.includes('week') && !roles.includes('topic') && !roles.includes('meet')) continue; // a list of deadlines
        const meet = numericMonths(tidy(of('meet')));
        const own = meetingIn(meet, yearFor);
        const meeting = /מפגש|\d|√|✓|(?:^|\s)[vVxX](?:\s|$)|יש/.test(flat(meet));
        weeks.push({ num, start: span[0] || '', end: span.at(-1) || '', topic: topicTitle(of('topic')), meeting, ...(own.date ? { meetingAt: own } : {}) });
    }
    return { weeks, due };
}

// ------------------------------------------------------------------ free text: one line per week or assignment

const ORDINALS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי', 'שמיני', 'תשיעי', 'עשירי'];
const WEEK_LINE = new RegExp(`^[\\s•●▪*·–-]*שבוע(?:ות)?\\s*(?:ה?לימוד\\s*)?(?:מס(?:פר|')?\\s*)?(\\d{1,2}|${ORDINALS.join('|')})(?!\\s?[./]\\s?\\d|\\d)(?:\\s*(?:[-–,]|ו-?|עד)\\s*(\\d{1,2})(?!\\s?[-–./]\\s?\\d|\\d))?`);
const DAY = '\\d{1,2}\\s?[./]\\s?\\d{1,2}(?:\\s?[./]\\s?\\d{2,4})?';
const SPAN = new RegExp(`\\(?\\s*(?:בתאריכים|בתאריך|מתאריך|בין|מ-?)?\\s*${DAY}\\s*(?:[-–]|עד|ועד|ל-?)\\s*${DAY}\\s*\\)?`);
const TRIGGER = /(?:[\s,.;:(+–-]*(?:יש\s+ל?הגיש|להגיש|הגשת|הגשה|להגשה|מועד|תאריך|אחרון|של|את|עד|ל?הגשת|פתיחת|\+))+[\s:–-]*$/;

export function parseLines(text, yearFor) {
    const weeks = [], due = [], meetings = [], exams = [];
    const lines = fullRanges(numericMonths(text)).split('\n', 5000).map(l => l.replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim());
    // "3.11-8.11: פרק 1", "1 3.11-8.11 פרק 1" (a table read by OCR)
    const bare = new RegExp(`^[•●▪*·\\s]*(?:(\\d{1,2})[.)]?\\s+)?(?=\\(?${SPAN.source.slice(3)})`);
    let week = null;
    for (const line of lines) {
        if (!line) { week = null; continue; }
        const w = WEEK_LINE.exec(line);
        const b = w ? null : bare.exec(line);
        let rest = line;
        if (w || b) {
            rest = line.slice((w || b)[0].length);
            // Dates come right after the week number or in brackets; "סעיפים 1.2-1.4" is not a date.
            let span = SPAN.exec(rest);
            if (span && !/^[\s:,(–-]*$/.test(rest.slice(0, span.index)) && !/[(במ]/.test(span[0])) span = null;
            const single = span ? null : new RegExp(`^[\\s:,(–-]*(?:החל מ|מתחיל ב|ה?מתחיל|מ|ב)?-?\\s*(${DAY})\\)?`).exec(rest);
            const dates = readDates(span?.[0] || single?.[1] || '', yearFor).sort();
            if (span) rest = `${rest.slice(0, span.index)} ${rest.slice(span.index + span[0].length)}`;
            else if (single) rest = rest.slice(single[0].length);
            const num = w ? Number(w[1]) || ORDINALS.indexOf(w[1]) + 1 : Number(b[1]) || null;
            week = { num, last: Number(w?.[2]) || null, start: dates[0] || '', end: dates.at(-1) || '', topic: '', meeting: false };
            weeks.push(week);
        }

        const exam = /(?:בחינה|בחינת|מבחן|מועד\s+[אבג]'?(?![א-ת]))/.test(line) && !new RegExp(ASSIGNMENT.source).test(line) && readDates(line, yearFor);
        if (exam?.length && !w && !b) {
            const own = meetingIn(line, yearFor);
            const moeds = [...line.matchAll(/מועד\s+([אבג])/g)].map(m => m[1]);
            exam.slice(0, 3).forEach((date, i) => exams.push({ title: 'בחינה סופית', date, time: exam.length === 1 ? own.time : '', endTime: exam.length === 1 ? own.endTime : '', moed: moeds[i] || '' }));
            continue;
        }

        // Each assignment owns the text up to the next one; a date before a single one counts too.
        const marks = [...rest.matchAll(ASSIGNMENT)];
        marks.forEach((m, i) => {
            const own = rest.slice(m.index + m[0].length, marks[i + 1]?.index ?? rest.length);
            const after = /(?:עד|הגש[הת]|מועד|תאריך|ב-|יום)[^\d]*(\d.*)$/.exec(own)?.[1] || own;
            const before = marks.length === 1 ? rest.slice(0, m.index) : '';
            const date = readDates(after, yearFor)[0] || readDates(own, yearFor)[0] || readDates(before, yearFor).at(-1) || '';
            due.push({ kind: assignmentKind(m[1]), num: m[2], date, points: pointsIn(own) });
        });

        const meet = /מפגש(?:\s*(?:הנחיה|מס(?:פר|')?))?\s*(?:\d{1,2}(?!\s?[./:]\s?\d)|ראשון|שני|שלישי|רביעי|חמישי|שישי|שביעי|שמיני)?/.exec(rest);
        if (meet && !marks.length) {
            const own = meetingIn(rest.slice(meet.index + meet[0].length), yearFor);
            if (own.date) { if (week && (w || b)) { week.meeting = true; week.meetingAt = own; } else meetings.push(own); }
            else if (week) week.meeting = true;
        } else if (meet && week) week.meeting = true;

        if (!week) continue;
        const cut = Math.min(marks[0]?.index ?? Infinity, meet?.index ?? Infinity);
        const words = (cut === Infinity ? rest : rest.slice(0, cut).replace(TRIGGER, '')).replace(/^[\s:.,()•●▪*·–-]+|[\s:,(–-]+$/g, '');
        // Following lines belong to the week when it has no topic yet, or as its bullet points.
        if (words.length > 1 && /[א-תA-Za-z]{2}/.test(words) && (w || b || !week.topic || /^[•●▪*·–-]/.test(line)) && week.topic.length < 120) week.topic = topicTitle(week.topic ? `${week.topic}, ${words}` : words);
    }
    return { weeks, due, meetings, exams };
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

const MAX_ROWS = 1500, MAX_ITEMS = 80; // far above any real course
const CODE = /(?<![\d./-])(\d{5})(?![\d./-])/;
export const courseCodeIn = (text, name = '') => /הקורס:? ?(\d{5})/.exec(cleanSource(text))?.[1] || CODE.exec(name)?.[1] || CODE.exec(text.slice(0, 1500))?.[1] || '';

/** "2025א", "א2025", "סמסטר א' 2024-25" */
function termIn(t) {
    const m = /(20\d\d)\s*([אבג])(?![א-ת"])/.exec(t);
    if (m) return { year: Number(m[1]), term: { א: 'a', ב: 'b', ג: 'c' }[m[2]] };
    const r = /(?<![א-ת])([אבג])'?\s?(20\d\d)(?:\s?[-/–]\s?(?:20)?(\d\d)(?!\d))?/.exec(t);
    return r ? { year: r[3] ? 2000 + Number(r[3]) : Number(r[2]), term: { א: 'a', ב: 'b', ג: 'c' }[r[1]] } : null;
}
const termOf = start => {
    const [y, m] = start.split('-').map(Number);
    return m >= 9 ? { year: y + 1, term: 'a' } : m >= 6 ? { year: y, term: 'c' } : { year: y, term: 'b' };
};

/**
 * @param source  { text, rows, name }: the text, table cells if any, and the file's name
 * @param openu   the student is adding an Open University course, so a short message is enough
 * @param near    a date in the expected semester, for dates written without a year
 * @returns a draft (js/core/lookup.js), or null when there is no Open University schedule here
 */
export function parseBooklet({ text, rows = [], name = '' }, { openu = false, near = '' } = {}) {
    const t = tidy(cleanSource(text));
    rows = rows.slice(0, MAX_ROWS).map(r => r.slice(0, 20).map(c => cleanSource(String(c ?? '').slice(0, 1000))));
    const file = tidy(cleanSource(name).slice(0, 200)).replace(/\.\w+$/, '').replace(/_/g, ' ');
    // Syllabi of other universities often list a textbook published by the Open University, so its
    // name counts only at the top; ממ"ן and ממ"ח are used nowhere else.
    if (!openu && !/ממ"[ןח]|(?<![א-ת])ממ[ןח](?![א-ת])|מטלת\s+מנ?חה/.test(t) && !/האו?נ?יברסיטה\s+הפתוחה/.test(t.slice(0, 400))) return null;

    let term = termIn(t) || termIn(file);
    // Dates without a year: from the semester's name, else the document's own full dates, else `near`.
    const stated = term ? '' : readDates(numericMonths(t).split('\n').filter(l => !/בחינה|בחינת|מבחן/.test(l)).join('\n')).sort()[0] || '';
    const anchor = stated && near && diffDays(near, stated) >= -60 && diffDays(near, stated) <= 305 ? near : stated || near;
    const yearFor = month => {
        // An academic year's first semester starts in the previous calendar year.
        if (term) return term.term === 'a' && month >= 8 ? term.year - 1 : term.year;
        if (!anchor) return 0;
        const y = Number(anchor.slice(0, 4));
        return [y - 1, y, y + 1].find(x => { const d = diffDays(anchor, `${x}-${pad(month)}-15`); return d >= -60 && d <= 305; }) || 0;
    };

    const table = parseSchedule(rows.length ? rows : textRows(t), yearFor);
    const pages = parseAssignments(t, yearFor);
    const full = pages.length >= 2 && table.weeks.length >= 4; // a booklet proper
    const lines = full ? null : parseLines(t, yearFor);
    const weeks = lines && lines.weeks.length > table.weeks.length ? lines.weeks : table.weeks;
    const due = [...table.due, ...(lines && !table.due.some(d => d.date) ? lines.due : [])];
    const dated = new Set([...pages, ...due].filter(a => a.date).map(a => keyOf(a.kind, a.num))).size;
    if (weeks.length < (openu ? 2 : 4) && dated < (openu ? 1 : 2)) return null;

    // A single date per week is the day it starts.
    const single = weeks.length > 1 && weeks.every(w => w.start === w.end);
    if (single) for (const w of weeks) if (w.start) w.end = addDays(w.start, 5);
    const days = weeks.flatMap(w => [w.start, w.end]).filter(Boolean).sort();
    // Not every table starts at week 1; its own numbering says where the semester began.
    const first = weeks.find(w => w.start === days[0]);
    const semester = days.length ? { startDate: addDays(startOfWeek(days[0]), first?.num > 1 && first.num < 20 ? -7 * (first.num - 1) : 0), endDate: days.at(-1) } : null;
    const weekOf = (date, fallback) => (semester && date ? Math.floor(diffDays(semester.startDate, date) / 7) + 1 : fallback);
    if (!term && semester) term = termOf(semester.startDate);

    const units = [];
    // Some schedules give only unit numbers ("1", "1,2"): one entry per unit, over all its weeks.
    const numbered = new Map();
    weeks.forEach((w, i) => {
        if (/^\d{1,2}(?:\s*(?:,|ו-?|[-–])\s*\d{1,2})*$/.test(w.topic)) {
            const list = w.topic.match(/\d+/g).map(Number);
            const nums = /^\d+\s*[-–]\s*\d+$/.test(w.topic) ? Array.from({ length: Math.abs(list[1] - list[0]) + 1 }, (_, k) => Math.min(...list) + k) : list;
            const week = weekOf(w.start, w.num || i + 1);
            for (const n of nums) {
                if (!numbered.has(n)) { numbered.set(n, { title: `יחידה ${n}`, unit: n, startWeek: week, endWeek: week }); units.push(numbered.get(n)); }
                numbered.get(n).endWeek = Math.max(numbered.get(n).endWeek, week);
            }
            return;
        }
        if (w.topic.length < 2 || /^[*\d\s]+$/.test(w.topic)) return;
        const startWeek = weekOf(w.start, w.num || i + 1);
        const endWeek = Math.max(startWeek, weekOf(w.end, w.last || startWeek));
        const last = units.at(-1);
        if (last && last.title === w.topic) last.endWeek = Math.max(last.endWeek, endWeek);
        else units.push({ title: w.topic, startWeek, endWeek });
    });

    const notes = [];
    const all = new Map(pages.map(a => [keyOf(a.kind, a.num), a]));
    for (const d of due) {
        const known = all.get(keyOf(d.kind, d.num));
        if (!known) { all.set(keyOf(d.kind, d.num), { ...d, points: d.points || 0, mandatory: false }); continue; }
        if (!known.points) known.points = d.points || 0;
        if (!known.date) known.date = d.date;
        // The booklets say that the date on the assignment itself is the binding one.
        else if (d.date && d.date !== known.date) notes.push(`${d.kind} ${d.num}: בטבלה ובדף המטלה כתובים תאריכים שונים. לקחתי את זה שבדף המטלה`);
    }
    const assignments = sortBy([...all.values()], a => `${a.date || '9'}${a.num}`)
        .map(a => ({ title: `${a.kind} ${a.num}`, date: a.date, time: '', points: a.points, mandatory: a.mandatory }));

    // A message may list only the first weeks; later deadlines show that the semester goes on.
    const lastDue = assignments.map(a => a.date).sort().at(-1);
    if (semester && lastDue && diffDays(semester.endDate, lastDue) > 7) semester.endDate = lastDue;

    const code = courseCodeIn(t, file);
    const title = flat(/הקורס:?\s*\d{5}\s*[-–]?\s*([^\n|]*)/.exec(t)?.[1] || '');
    // The schedule says in which weeks there is a meeting; the day and hour depend on the study
    // group, unless the schedule states them.
    const meetingWeeks = [
        ...weeks.filter(w => w.meeting && (w.start || w.meetingAt)).map(w => ({ week: weekOf(w.start, w.num), start: w.start || w.meetingAt.date, ...w.meetingAt })),
        ...(lines?.meetings || []).map(m => ({ week: weekOf(m.date, 0), start: m.date, ...m })),
    ];
    const exams = (lines?.exams || []).filter((e, i, list) => list.findIndex(x => x.date === e.date) === i);
    if (!assignments.length) notes.push('לא מצאתי כאן מטלות');
    else if (!assignments.some(a => a.points)) notes.push('משקלי המטלות לא מופיעים כאן. אפשר להוסיף אותם אחר כך בעריכת המטלה');
    const undated = assignments.filter(a => !a.date).map(a => a.title);
    if (undated.length) notes.push(`לא מצאתי תאריך הגשה ל: ${undated.join(', ')}`);

    return {
        institution: 'openu', code, name: title || (code ? `קורס ${code}` : 'קורס חדש'), credits: null, instructor: '', examWeight: null,
        minRequiredPoints: requiredPoints(t.slice(0, t.search(HEADER) < 0 ? 40000 : t.search(HEADER))),
        semesterName: '', semester, term, groups: [], meetingWeeks: meetingWeeks.slice(0, MAX_ITEMS), units: units.slice(0, MAX_ITEMS), meetings: [],
        assignments: assignments.slice(0, MAX_ITEMS), exams: exams.slice(0, 10), links: [], notes, weekly: false,
        booklet: true, scheduleOnly: !full,
    };
}

/** Unit numbers get the catalog's topic names when there are exactly as many of each. */
function nameUnits(units, topics) {
    const numbered = sortBy(units.filter(u => u.unit), u => u.unit);
    const names = new Map(numbered.length > 1 && numbered.length === topics.length ? numbered.map((u, i) => [u.unit, topics[i].title]) : []);
    return units.map(({ unit, ...u }) => (names.has(unit) ? { ...u, title: `${u.title} · ${names.get(unit)}` } : u));
}

/** Name, credits and links from the catalog; topics too when the booklet has no weekly table. */
export function mergeBooklet(booklet, catalog) {
    if (!catalog) return booklet;
    return {
        ...booklet, name: catalog.name || booklet.name, credits: catalog.credits ?? booklet.credits, links: catalog.links,
        semester: booklet.semester || catalog.semester, groups: catalog.groups || [], minRequiredPoints: booklet.minRequiredPoints ?? catalog.minRequiredPoints ?? null,
        units: booklet.units.length ? nameUnits(booklet.units, catalog.units) : catalog.units,
        estimatedUnits: !booklet.units.length && !!catalog.units.length,
        notes: booklet.units.length ? booklet.notes : [...booklet.notes, ...(catalog.units.length ? ['אין כאן חלוקה לשבועות, אז חלוקת הנושאים משוערת לפי הקטלוג'] : [])],
    };
}

export const bookletIsOld = (booklet, today) => !!booklet.booklet && !!booklet.semester && addDays(booklet.semester.endDate, 14) < today;
