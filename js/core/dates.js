// Date helpers. All calendar dates are ISO strings (YYYY-MM-DD) in the user's local time;
// arithmetic goes through UTC so DST changes never shift a day.

export const DAY_MS = 24 * 60 * 60 * 1000;

export const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const HEBREW_DAYS_SHORT = ["א'", "ב'", "ג'", "ד'", "ה'", "ו'", "ש'"];
export const HEBREW_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function isValidISODate(s) {
    const m = ISO_RE.exec(String(s ?? ''));
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function isValidTime(s) {
    return TIME_RE.test(String(s ?? ''));
}

export function toISODate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function todayISO(now = new Date()) {
    return toISODate(now);
}

/** Local-midnight Date for an ISO date, or null. */
export function parseISODate(s) {
    if (!isValidISODate(s)) return null;
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function utcDay(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
}

/** Whole days from a to b (b - a). */
export function diffDays(a, b) {
    return Math.round((utcDay(b) - utcDay(a)) / DAY_MS);
}

export function addDays(iso, n) {
    const t = new Date(utcDay(iso) + n * DAY_MS);
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(iso) {
    return new Date(utcDay(iso)).getUTCDay();
}

/** Sunday (or `weekStart`) on or before the date. */
export function startOfWeek(iso, weekStart = 0) {
    const wd = weekdayOf(iso);
    return addDays(iso, -((wd - weekStart + 7) % 7));
}

/** Local Date for a date + optional HH:MM time. */
export function dateTimeOf(iso, time) {
    const base = parseISODate(iso);
    if (!base) return null;
    if (isValidTime(time)) {
        const [h, m] = time.split(':').map(Number);
        base.setHours(h, m, 0, 0);
    }
    return base;
}

export function formatDate(iso, style = 'short') {
    if (!isValidISODate(iso)) return iso ? String(iso) : '';
    const [y, m, d] = iso.split('-').map(Number);
    switch (style) {
        case 'short': return `${d}/${m}`;
        case 'numeric': return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
        case 'month': return `${d} ב${HEBREW_MONTHS[m - 1]}`;
        case 'long': return `${d} ב${HEBREW_MONTHS[m - 1]} ${y}`;
        case 'weekday': return `יום ${HEBREW_DAYS[weekdayOf(iso)]}, ${d} ב${HEBREW_MONTHS[m - 1]}`;
        case 'weekdayShort': return `${HEBREW_DAYS_SHORT[weekdayOf(iso)]} ${d}/${m}`;
        default: return iso;
    }
}

/** "20–26 בדצמבר", or "27 בדצמבר – 2 בינואר" across months. */
export function formatDateRange(start, end) {
    return start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(8))}–${formatDate(end, 'month')}` : `${formatDate(start, 'month')} – ${formatDate(end, 'month')}`;
}

export function formatTimeRange(time, endTime) {
    if (isValidTime(time) && isValidTime(endTime)) return `${time}–${endTime}`;
    return isValidTime(time) ? time : '';
}

/** Hebrew relative-day phrase: היום / מחר / בעוד 3 ימים / לפני יומיים … */
export function relativeDays(n) {
    if (n === 0) return 'היום';
    if (n === 1) return 'מחר';
    if (n === -1) return 'אתמול';
    if (n === 2) return 'בעוד יומיים';
    if (n === -2) return 'לפני יומיים';
    if (n > 0) return `בעוד ${n} ימים`;
    return `לפני ${-n} ימים`;
}

export function pluralDays(n) {
    if (n === 1) return 'יום אחד';
    if (n === 2) return 'יומיים';
    return `${n} ימים`;
}

export function pluralWeeks(n) {
    if (n === 1) return 'שבוע';
    if (n === 2) return 'שבועיים';
    return `${n} שבועות`;
}

export function greeting(now = new Date()) {
    const h = now.getHours();
    if (h < 5) return 'לילה טוב';
    if (h < 12) return 'בוקר טוב';
    if (h < 17) return 'צהריים טובים';
    if (h < 21) return 'ערב טוב';
    return 'לילה טוב';
}
