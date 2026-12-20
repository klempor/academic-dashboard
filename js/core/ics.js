// iCalendar (RFC 5545) export: meetings, assignment deadlines and exams.
// Times are Israel time (TZID=Asia/Jerusalem with its VTIMEZONE). Floating times would be
// read as UTC by Google Calendar subscriptions, shifting every event by 2–3 hours.

import { addDays, isValidTime } from './dates.js';
import { MEETING_TYPES } from './schema.js';
import { courseEmoji } from './emoji.js';

function esc(text) {
    return String(text ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold to 75 octets per line (UTF-8 aware). */
function fold(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const out = [];
    let cur = '';
    let curBytes = 0;
    for (const ch of line) {
        const b = enc.encode(ch).length;
        if (curBytes + b > (out.length ? 74 : 75)) {
            out.push(cur);
            cur = '';
            curBytes = 0;
        }
        cur += ch;
        curBytes += b;
    }
    out.push(cur);
    return out.join('\r\n ');
}

const d8 = iso => iso.replace(/-/g, '');
const dt = (iso, time) => `${d8(iso)}T${time.replace(':', '')}00`;

const TZID = 'Asia/Jerusalem';
// Israel since 2013: DST from the Friday before the last Sunday of March, to the last Sunday of October, at 02:00.
const VTIMEZONE = [
    'BEGIN:VTIMEZONE', `TZID:${TZID}`, `X-LIC-LOCATION:${TZID}`,
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0300', 'TZNAME:IDT', 'DTSTART:19700327T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=23,24,25,26,27,28,29;BYDAY=FR', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0300', 'TZOFFSETTO:+0200', 'TZNAME:IST', 'DTSTART:19701025T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
    'END:VTIMEZONE',
];

function stampUTC(now) {
    return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function addHour(time) {
    const [h, m] = time.split(':').map(Number);
    return `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function event({ uid, date, time, endTime, summary, description, location, url, alarm }, now) {
    const lines = ['BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stampUTC(now)}`];
    if (isValidTime(time)) {
        lines.push(`DTSTART;TZID=${TZID}:${dt(date, time)}`);
        lines.push(`DTEND;TZID=${TZID}:${dt(date, isValidTime(endTime) && endTime > time ? endTime : addHour(time))}`);
    } else {
        lines.push(`DTSTART;VALUE=DATE:${d8(date)}`);
        lines.push(`DTEND;VALUE=DATE:${d8(addDays(date, 1))}`);
    }
    lines.push(`SUMMARY:${esc(summary)}`);
    if (description) lines.push(`DESCRIPTION:${esc(description)}`);
    if (location) lines.push(`LOCATION:${esc(location)}`);
    if (url) lines.push(`URL:${esc(url)}`);
    if (alarm) {
        lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(summary)}`, `TRIGGER:${alarm}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
    return lines;
}

/**
 * @param state v3 state
 * @param opts { meetings, assignments, exams } booleans (default all true)
 */
export function buildICS(state, { meetings = true, assignments = true, exams = true, now = new Date() } = {}) {
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Semi//HE',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:סמי · הסמסטר שלי',
        `X-WR-TIMEZONE:${TZID}`,
        ...VTIMEZONE,
    ];
    for (const c of state.courses) {
        const name = `${courseEmoji(c)} ${c.name}`;
        if (meetings) {
            for (const m of c.meetings) {
                if (!m.date) continue;
                const type = m.type && m.type !== 'meeting' ? `${MEETING_TYPES[m.type]}: ` : '';
                lines.push(...event({ uid: `${c.id}-${m.id}@academic-dashboard`, date: m.date, time: m.time, endTime: m.endTime, summary: `${name} · ${type}${m.title}`, location: m.location, url: m.url, description: c.instructor ? `מרצה: ${c.instructor}` : '' }, now));
            }
        }
        if (assignments) {
            for (const a of c.assignments) {
                if (!a.date) continue;
                lines.push(...event({ uid: `${c.id}-${a.id}@academic-dashboard`, date: a.date, time: a.time, summary: `📝 הגשה: ${a.title} · ${c.name}`, description: a.points ? `${a.points} נקודות` : '', alarm: '-P1D' }, now));
            }
        }
        if (exams) {
            for (const e of c.exams) {
                if (!e.date) continue;
                lines.push(...event({ uid: `${c.id}-${e.id}@academic-dashboard`, date: e.date, time: e.time, endTime: e.endTime, summary: `🎓 ${e.title}${e.moed ? ` (מועד ${e.moed})` : ''} · ${c.name}`, location: e.location, alarm: '-P3D' }, now));
            }
        }
    }
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
}
