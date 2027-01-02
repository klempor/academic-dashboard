// Fetches public course data from Israeli universities. Tel Aviv and the Technion have open
// CORS and are read directly; the Hebrew University and the Open University go through the
// Semi server (server/src/university.js). Interpretation is in js/core/lookup.js.

import { apiBase } from './sync.js';
import { loadCatalog, fetchCatalogCourse } from './catalog.js';
import { toISODate } from '../core/dates.js';
import {
    hujiResults, hujiDraft, hujiDegree, hujiInTerm, tauSearch, tauDraft, technionSearch, technionDraft, technionTeaching,
    openuResults, openuDraft, sameCode,
} from '../core/lookup.js';

const TAU = 'https://arazim-project.com/data/';
const TECHNION = 'https://raw.githubusercontent.com/michael-maltsev/technion-sap-info-fetcher/gh-pages/';

const memo = new Map();
/** Remember successful results for the session; failures are retried. */
function once(key, fn) {
    if (!memo.has(key)) memo.set(key, fn().catch(e => { memo.delete(key); throw e; }));
    return memo.get(key);
}

async function request(url, notFound = 'לא נמצא') {
    let r;
    try { r = await fetch(url); } catch { throw new Error(navigator.onLine === false ? 'אין חיבור לאינטרנט' : 'האתר של האוניברסיטה לא עונה כרגע'); }
    if (r.status === 404) throw Object.assign(new Error(notFound), { notFound: true });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'האתר של האוניברסיטה לא עונה כרגע');
    return r;
}
const getJSON = (url, notFound) => request(url, notFound).then(r => r.json());
const api = (path, params) => `${apiBase()}/v1/uni${path}?${new URLSearchParams(params)}`;

async function getPage(url, notFound) {
    const r = await request(url, notFound);
    const charset = /charset=([\w-]+)/i.exec(r.headers.get('content-type') || '')?.[1];
    const bytes = await r.arrayBuffer();
    const guess = charset || (/charset=["']?windows-1255/i.test(new TextDecoder('latin1').decode(bytes.slice(0, 3000))) ? 'windows-1255' : 'utf-8');
    return new TextDecoder(guess).decode(bytes);
}

// ------------------------------------------------------------------ per university

const tauData = ({ year, term }) => once(`tau${year}${term}`, () => getJSON(`${TAU}courses-${year}${term}.json`, 'הקורסים של הסמסטר הזה עוד לא פורסמו'));
const tauSemester = ({ year, term }) => once('tauinfo', () => getJSON(`${TAU}info.json`)).then(info => {
    const s = info?.semesters?.[`${year}${term}`];
    return s?.startDate && s?.endDate ? { startDate: toISODate(new Date(s.startDate)), endDate: toISODate(new Date(s.endDate)) } : null;
}).catch(() => null);

async function technionData({ year, term }) {
    const list = await once('techsem', () => getJSON(`${TECHNION}last_semesters.json`));
    const wanted = list.find(s => s.year === year - 1 && s.semester === (term === 'b' ? 201 : 200));
    if (!wanted) throw Object.assign(new Error('הקורסים של הסמסטר הזה עוד לא פורסמו'), { notFound: true });
    const courses = await once(`tech${wanted.year}${wanted.semester}`, () => getJSON(`${TECHNION}courses_${wanted.year}_${wanted.semester}.json`));
    return { courses, semester: technionTeaching(courses, { startDate: wanted.start, endDate: wanted.end }) };
}

/** The semester's dates from the institution's own calendar (courses/<institution>/_institution.json). */
async function official(institution, { year, term }) {
    const index = await loadCatalog().catch(() => null);
    const s = index?.institutions.find(i => i.id === institution)?.semesters?.find(x => x.id === `${year}${term}`);
    return s ? { startDate: s.startDate, endDate: s.endDate } : null;
}

/** The Open University's official semester dates, and community files for a course in that semester. */
async function openuCommunity(code, { year, term }) {
    const index = await loadCatalog().catch(() => null);
    const id = `${year}${term}`;
    const s = index?.institutions.find(i => i.id === 'openu')?.semesters?.find(x => x.id === id);
    const entries = (index?.courses || []).filter(c => c.institution === 'openu' && c.semester === id && (!code || sameCode(c.code, code)));
    return { semester: s ? { startDate: s.startDate, endDate: s.endDate } : null, entries, index };
}

const PROVIDERS = {
    huji: {
        async search(q, sem) {
            const code = q.replace(/\D/g, '');
            if (code.length >= 4 && /^[\d\s-]+$/.test(q)) {
                const d = await this.course(code, sem);
                return [{ institution: 'huji', code: d.code, name: d.name, sub: d.semesterName, credits: d.credits }];
            }
            return hujiResults(await getJSON(api('/huji/search', { q, year: sem.year }))).filter(c => hujiInTerm(c.period, sem.term));
        },
        course: (code, sem) => once(`huji${code}${sem.year}${sem.term}`, async () => hujiDraft(
            await getJSON(api('/huji/course', { code, year: sem.year }), `קורס ${code} לא נמצא בשנתון`), sem, await official('huji', sem))),
    },
    tau: {
        search: async (q, sem) => tauSearch(await tauData(sem), q),
        course: async (code, sem) => tauDraft(await tauData(sem), code, await official('tau', sem) || await tauSemester(sem)),
    },
    technion: {
        search: async (q, sem) => technionSearch((await technionData(sem)).courses, q),
        async course(code, sem) {
            const { courses, semester } = await technionData(sem);
            return technionDraft(courses, code, await official('technion', sem) || semester);
        },
    },
    openu: {
        async search(q, sem) {
            const code = q.replace(/\D/g, '');
            if (code.length === 5 && /^[\d\s-]+$/.test(q)) {
                const d = await this.course(code, sem);
                return [{ institution: 'openu', code: d.code, name: d.name, sub: '', credits: d.credits }];
            }
            // Registration pages list only semesters that are open, so fall back to the other one.
            for (const term of sem.term === 'b' ? ['b', 'a'] : ['a', 'b', 'c']) {
                const found = openuResults(await getPage(api('/openu/groups', { q, year: sem.year, term })));
                if (!found.length) continue;
                const { entries } = await openuCommunity('', sem);
                return found.map(r => (entries.some(e => sameCode(e.code, r.code)) ? { ...r, sub: 'יש לוח זמנים מלא ✓' } : r));
            }
            return [];
        },
        course: (code, sem) => once(`openu${code}${sem.year}${sem.term}`, async () => {
            const [page, { semester, entries, index }, groups] = await Promise.all([
                getPage(api('/openu/course', { code, year: sem.year }), `קורס ${code} לא נמצא בקטלוג`),
                openuCommunity(code, sem),
                getPage(api('/openu/groups', { code, year: sem.year, term: sem.term })).catch(() => ''),
            ]);
            const files = await Promise.all(entries.map(entry => fetchCatalogCourse(index, entry).then(course => ({ entry, course })).catch(() => null)));
            return openuDraft(page, code, semester, files.filter(Boolean), groups);
        }),
    },
};

export const searchCourses = (institution, q, sem) => PROVIDERS[institution].search(q.trim(), sem);

export async function fetchDraft(institution, code, sem) {
    const draft = await PROVIDERS[institution].course(code, sem);
    if (!draft) throw Object.assign(new Error(`קורס ${code} לא נמצא`), { notFound: true });
    return structuredClone(draft);
}

export const searchDegrees = async (q, sem) => (await getJSON(api('/huji/degrees', { q, year: sem.year })))
    .map(d => ({ id: d.id, name: d.roadmap?.name?.he || d.departmentName?.he || '', sub: [d.learningProgramDisplayName?.he, d.facultyName?.he || d.departmentName?.he].filter(Boolean).join(' · '), bachelor: d.learningProgramCode === '001' }))
    .filter(d => d.name)
    .sort((a, b) => Number(b.bachelor) - Number(a.bachelor));

export const fetchDegree = (id, sem) => once(`degree${id}${sem.year}`, () => getJSON(api('/huji/degree', { id, year: sem.year })))
    .then(raw => hujiDegree(raw, sem.term));
