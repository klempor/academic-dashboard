// Read-only proxy to public university course pages that browsers cannot reach directly (no CORS).
// Only the endpoints below, only with validated parameters; bodies are streamed or joined without
// parsing (10 ms CPU limit), and js/core/lookup.js interprets them in the browser.
// Tel Aviv and the Technion have open CORS, so the app fetches them without this server.

import { fail } from './http.js';

const HUJI = 'https://shnaton.huji.ac.il/api';
const OPENU_COURSE = 'https://www.openu.ac.il/courses/';
const OPENU_GROUPS = 'https://sheilta.apps.openu.ac.il/CoursesRegistration/Pages/GroupSearchResults.aspx';
const UA = 'Mozilla/5.0 (compatible; SemiPlanner/1.0; +https://github.com/klempor/academic-dashboard)';
const CACHE = 'public, max-age=3600';

async function upstream(url, init = {}) {
    let r;
    try {
        r = await fetch(url, { ...init, headers: { 'user-agent': UA, ...init.headers }, signal: AbortSignal.timeout(30_000) });
    } catch {
        fail(502, 'university_down', 'האתר של האוניברסיטה לא עונה כרגע, נסו שוב בעוד כמה דקות');
    }
    if (r.status === 404 || r.status === 400) return null;
    if (!r.ok) fail(502, 'university_down', 'האתר של האוניברסיטה לא עונה כרגע, נסו שוב בעוד כמה דקות');
    return r;
}

const pass = (body, type) => new Response(body, { headers: { 'content-type': type, 'cache-control': CACHE } });
const notFound = () => fail(404, 'course_not_found', 'הקורס לא נמצא. בדקו את המספר, או שהוא לא נלמד השנה');

export async function handleUniversity(path, params) {
    const q = (params.get('q') || '').trim().slice(0, 80);
    const code = /^\d{4,6}$/.test(params.get('code') || '') ? params.get('code') : '';
    const year = /^20\d\d$/.test(params.get('year') || '') ? params.get('year') : fail(400, 'bad_year', 'חסרה שנה');
    const JSON_TYPE = 'application/json; charset=utf-8';

    switch (path) {
        case '/huji/search': {
            if (q.length < 2) fail(400, 'short_query', 'כתבו לפחות שתי אותיות');
            const r = await upstream(`${HUJI}/courses/search-advanced?include=1`, {
                method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ year: Number(year), q }),
            });
            return pass(r ? r.body : '[]', JSON_TYPE);
        }
        case '/huji/course': {
            if (!code) fail(400, 'bad_code', 'מספר קורס לא תקין');
            const [course, syllabus] = await Promise.all([
                upstream(`${HUJI}/courses/code/${code}?year=${year}`).then(r => r?.text()),
                upstream(`${HUJI}/syllabus?courseCode=${code}&year=${year}`).then(r => r?.text()).catch(() => null),
            ]);
            const id = /"id":(\d+)/.exec(course || '')?.[1];
            if (!id) notFound();
            const [groups, assignments] = await Promise.all([
                upstream(`${HUJI}/courses/groups-with-sessions?year=${year}&courseIds=${id}`).then(r => r?.text()),
                upstream(`${HUJI}/assignments?year=${year}&courseId=${id}`).then(r => r?.text()).catch(() => null),
            ]);
            return pass(`{"course":${course},"groups":${groups || 'null'},"assignments":${assignments || 'null'},"syllabus":${syllabus || 'null'}}`, JSON_TYPE);
        }
        case '/huji/degrees': {
            if (q.length < 2) fail(400, 'short_query', 'כתבו לפחות שתי אותיות');
            const r = await upstream(`${HUJI}/yearly-roadmaps/search?year=${year}&name=${encodeURIComponent(q)}`);
            return pass(r ? r.body : '[]', JSON_TYPE);
        }
        case '/huji/degree': {
            const id = /^\d{1,9}$/.exec(params.get('id') || '')?.[0] || fail(400, 'bad_id', 'מסלול לא תקין');
            const r = await upstream(`${HUJI}/yearly-roadmaps/${id}/thresholds?year=${year}`);
            return pass(r ? r.body : '[]', JSON_TYPE);
        }
        case '/openu/course': {
            if (!code) fail(400, 'bad_code', 'מספר קורס לא תקין');
            const r = await upstream(`${OPENU_COURSE}${code}.htm`) || notFound();
            return pass(r.body, r.headers.get('content-type') || 'text/html'); // windows-1255 or UTF-8, decoded in the app
        }
        case '/openu/groups': {
            if (!code && q.length < 2) fail(400, 'short_query', 'כתבו לפחות שתי אותיות');
            const semester = `${year}${params.get('term') === 'b' ? 'ב' : params.get('term') === 'c' ? 'ג' : 'א'}`;
            const filter = code ? `CourseIDs=,${code},` : `CourseName=${encodeURIComponent(q)}`;
            const r = await upstream(`${OPENU_GROUPS}?Semester=${encodeURIComponent(semester)}&${filter}&Degree=0&GeographicalArea=,01,02,03,04,05,06,07,09,&InstructionHours=00:01&Days=111111&InstructionType=RFMFRTMT&Page=1`);
            return pass(r ? r.body : '', 'text/html; charset=utf-8');
        }
    }
    fail(404, 'not_found', 'כתובת לא קיימת');
}
