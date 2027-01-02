// "Add courses" sheet: look courses up at the university, or read them from a syllabus.
// Both paths end in one review step, and nothing is added before the student confirms it.

import { html, setHTML, cls } from './html.js';
import { icon, appMark } from './icons.js';
import { openSheet, toast } from './overlay.js';
import { confetti } from './fun.js';
import { ui } from './uistate.js';
import { signInSheet } from './account.js';
import { setInstitution, myInstitution, mySemester } from './institution.js';
import { emojiSheet, emojiButton, emojiLine } from './emoji.js';
import { copyText } from '../flows.js';
import { searchCourses, fetchDraft, searchDegrees, fetchDegree } from '../services/university.js';
import { readDocument, readHTML, ACCEPT } from '../services/documents.js';
import {
    UNIVERSITIES, likelySemester, parseCodes, sameCode, groupChoices, groupMeetings, needsGroup, groupText, slotText, draftToCourse, courseAdditions, hebrewYear,
} from '../core/lookup.js';
import { classifyPaste, condense, extractJSON, draftsFromAI, draftIsEmpty, manualPrompt, MAX_SYLLABUS_CHARS, MIN_SYLLABUS_CHARS } from '../core/syllabus.js';
import { parseBooklet, mergeBooklet, bookletIsOld, courseCodeIn } from '../core/booklet.js';
import { COURSE_COLORS, SCHEMA_VERSION } from '../core/schema.js';
import { courseEmoji } from '../core/emoji.js';
import { diffDays, formatDate, formatDateRange, todayISO, isValidTime, HEBREW_DAYS } from '../core/dates.js';

const LATER = '-';
const MANUAL = 'manual';
const GROUP = 'קבוצת לימוד';

/**
 * @param opts.tab       'uni' | 'file'
 * @param opts.courseId  complete this course instead of adding a new one
 */
export function importSheet(app, { tab = 'uni', courseId = '' } = {}) {
    const today = todayISO(app.now());
    // The student's institution and semester are known from before; asked here only the first time.
    const mine = app.state.semester.institution;
    const searchable = !!UNIVERSITIES[mine];
    const own = /^(\d{4})([ab])$/.exec(mySemester(app)?.id || '');
    const st = {
        step: 'start', tab: mine && !searchable ? 'file' : tab,
        uni: searchable ? mine : UNIVERSITIES[ui.catalogInstitution] ? ui.catalogInstitution : 'huji',
        pickUni: !searchable,
        sem: own && mySemester(app).endDate >= today ? { year: Number(own[1]), term: own[2] } : likelySemester(today),
        q: '', results: null, searching: false, error: '',
        basket: [],             // [{ institution, code, name }]
        degree: null,           // { q, results, picked, years, year, chosen:Set }
        text: '', busy: '', ownAI: false,
        drafts: [],             // [{ draft, picks: { label: groupId }, off: Set, target }]
    };
    let searchId = 0;
    let pasted = null;          // { text, rows } of a table pasted from a web page or Word
    let timer = null;
    let closed = false;

    const sheet = openSheet({
        title: courseId ? 'השלמת הקורס' : 'הוספת קורסים',
        done: false, cancel: 'סגירה', className: 'import-sheet',
        body: '',
        onClose: () => { closed = true; clearTimeout(timer); },
    });
    const has = code => app.state.courses.find(c => sameCode(c.code, code));
    const termName = t => ({ a: 'סמסטר א׳', b: 'סמסטר ב׳', c: 'סמסטר קיץ' }[t]);
    const openu = () => (courseId ? app.state.courses.find(c => c.id === courseId)?.institution === 'openu' : st.uni === 'openu');
    const render = () => { if (!closed) setHTML(sheet.body, view()); };
    const partial = (id, content) => { const el = sheet.body.querySelector(`#${id}`); if (el) setHTML(el, content); };

    // -------------------------------------------------------------- views

    const view = () => ({ start: startView, degree: degreeView, loading: loadingView, review: reviewView }[st.step]());

    const startView = () => html`<div class="vstack gap-16">
        ${courseId ? '' : html`<div class="segmented block" role="group" aria-label="איך להוסיף">
            <button type="button" data-imp="tab" data-v="uni" aria-pressed="${st.tab === 'uni'}">🏫 מהאוניברסיטה</button>
            <button type="button" data-imp="tab" data-v="file" aria-pressed="${st.tab === 'file'}">📄 מסילבוס</button>
        </div>`}
        ${st.tab === 'uni' ? uniView() : fileView()}
    </div>`;

    const termDates = () => {
        const s = app.catalog.index?.institutions.find(i => i.id === st.uni)?.semesters?.find(x => x.id === `${st.sem.year}${st.sem.term}`);
        return s ? html`<div class="field-hint" style="margin-top:-8px;text-align:center">${formatDateRange(s.startDate, s.endDate)}</div>` : '';
    };
    const uniView = () => html`
        ${!st.pickUni ? html`<div class="hstack imp-uni"><strong>🏫 ${UNIVERSITIES[st.uni].name}</strong><button type="button" class="link-btn" data-imp="switch-uni">קורס ממוסד אחר?</button></div>` : html`
        ${searchable ? '' : html`<div class="section-label" style="margin:0">${mine ? `אין עדיין חיפוש ישיר ב${myInstitution(app)?.name || 'מוסד שלכם'}. אפשר לחפש קורס ממוסד אחר:` : '🏫 איפה לומדים? סמי יזכור'}</div>`}
        <div class="inst-chips wrap" role="group" aria-label="מוסד">
            ${Object.values(UNIVERSITIES).map(u => html`<button type="button" class="inst-chip" data-imp="uni" data-v="${u.id}" aria-pressed="${st.uni === u.id}">${u.short}</button>`)}
            <button type="button" class="inst-chip" data-imp="other">מוסד אחר</button>
        </div>`}
        <div class="segmented block" role="group" aria-label="סמסטר">
            ${['a', 'b'].map(t => html`<button type="button" data-imp="term" data-v="${t}" aria-pressed="${st.sem.term === t}">${termName(t)} ${hebrewYear(st.sem.year)}</button>`)}
        </div>
        ${termDates()}
        ${st.uni === 'huji' ? html`<button type="button" class="card imp-degree tappable" data-imp="degree">
            <span class="emoji-badge" aria-hidden="true">🎓</span>
            <span class="row-main"><span class="row-title strong">כל קורסי החובה של התואר שלי</span><span class="row-sub">בוחרים תואר ושנה, וסמי מביא את כולם בבת אחת</span></span>
            ${icon('chevron-forward', 'chevron')}
        </button>` : ''}
        ${st.uni === 'openu' ? html`${bookletDrop('📘', 'יש לי חוברת קורס או לוח זמנים', 'או רק קובץ לוח זמנים. סמי ימלא שבועות לימוד, ממ״נים ומועדי הגשה. PDF, Word או צילום מסך, בלי להתחבר')}
        <button type="button" class="link-btn" data-imp="tab" data-v="file" style="align-self:flex-start">💬 פרסמו את הלו״ז בפורום? מדביקים את ההודעה כאן</button>
        <div class="section-label" style="margin:0">אין עדיין לוח זמנים? מתחילים מהקטלוג</div>` : ''}
        <div class="search">
            ${icon('search', 'icon-sm')}
            <input type="search" id="imp-q" value="${st.q}" placeholder="שם או מספר קורס" autocomplete="off" enterkeyhint="search" aria-label="חיפוש קורס" autofocus>
        </div>
        <div class="field-hint">${UNIVERSITIES[st.uni].codeHint}. אפשר להדביק כמה מספרים יחד 😉</div>
        <div id="imp-results" aria-live="polite">${resultsView()}</div>
        <div id="imp-basket" class="imp-foot">${basketView()}</div>`;

    const bookletDrop = (emoji, title, text, i = '') => html`<label class="card imp-degree imp-booklet tappable">
        <input type="file" accept="${ACCEPT}" multiple data-imp-file data-for="${i}">
        <span class="emoji-badge" aria-hidden="true">${emoji}</span>
        <span class="row-main"><span class="row-title strong">${title}</span><span class="row-sub">${text}</span></span>
        ${icon('plus', 'chevron')}
    </label>`;
    const whereBooklet = html`<details class="imp-own"><summary>איפה מוצאים את זה?</summary>
        <p class="fine" style="margin:8px 0 0">באתר הקורס, בקובץ שנקרא בדרך כלל "חוברת הקורס" או "לוח זמנים ופעילויות", שעולה לקראת תחילת הסמסטר. יש קורסים שמפרסמים את הלו״ז רק בהודעה בפורום: מעתיקים אותה ומדביקים בסמי. הכול נקרא במכשיר שלכם ולא נשלח לשום מקום.</p></details>`;

    const resultsView = () => {
        if (st.searching) return html`<div class="imp-wait"><span class="imp-spin"></span> מחפש ב${UNIVERSITIES[st.uni].short}…</div>`;
        if (st.error) return html`<div class="banner" style="--c: var(--orange)">${icon('alert')}<span>${st.error}</span></div>`;
        if (!st.results) return html`<p class="fine">המידע מגיע מ${UNIVERSITIES[st.uni].credit}</p>`;
        if (!st.results.length) return html`<div class="banner" style="--c: var(--orange)"><span>לא מצאתי קורס כזה ב${termName(st.sem.term)}. נסו מילה אחרת, או <button type="button" class="link-btn" data-imp="tab" data-v="file">העלו סילבוס</button></span></div>`;
        return html`<div class="list">${st.results.slice(0, 40).map(r => {
            const mine = has(r.code);
            const picked = st.basket.some(b => b.institution === r.institution && b.code === r.code);
            return html`<button type="button" class="row tappable" data-imp="pick" data-code="${r.code}" aria-pressed="${picked}" ${mine ? 'disabled' : ''}>
                <span class="avatar sm" style="--c: var(--accent)">${courseEmoji(r)}</span>
                <span class="row-main"><span class="row-title strong">${r.name}</span><span class="row-sub"><span class="tabular">${r.code}</span>${r.sub ? html`<span>${r.sub}</span>` : ''}${r.credits ? html`<span>${r.credits} נ״ז</span>` : ''}</span></span>
                ${mine ? html`<span class="chip green">כבר אצלך</span>` : html`<span class="${cls('imp-check', picked && 'on')}">${icon(picked ? 'check' : 'plus', 'icon-sm', 2.6)}</span>`}
            </button>`;
        })}</div>`;
    };

    const basketView = () => (st.basket.length ? html`
        <div class="course-dots">${st.basket.map(b => html`<button type="button" class="chip accent" data-imp="unpick" data-code="${b.code}" aria-label="הסרת ${b.name}">${courseEmoji(b)} ${b.name} ✕</button>`)}</div>
        <button type="button" class="btn btn-filled btn-block" data-imp="fetch">המשך עם ${st.basket.length === 1 ? 'הקורס' : `${st.basket.length} קורסים`}</button>` : '');

    const fileView = () => html`
        <label class="imp-drop" id="imp-drop">
            <input type="file" accept="${ACCEPT}" multiple data-imp-file>
            <span class="imp-drop-emoji" aria-hidden="true">📄</span>
            <strong>${openu() ? 'בחירת חוברת הקורס או קובץ לוח זמנים' : 'בחירת סילבוס, לוח זמנים או צילום מסך'}</strong>
            <span class="muted">${openu() ? 'PDF, Word או צילום מסך. אפשר גם כמה קבצים יחד, למשל לוח זמנים וממ״נים' : 'PDF, Word, תמונה או טקסט. אפשר גם לגרור לכאן, וכמה קבצים יחד'}</span>
        </label>
        ${openu() ? whereBooklet : ''}
        <div class="field">
            <label for="imp-text">${openu() ? 'או להדביק הודעה מהפורום' : 'או להדביק טקסט'}</label>
            <textarea class="input" id="imp-text" rows="4" placeholder="${openu() ? 'שבוע 1 (25.10-30.10): פרק 1…&#10;ממ״ן 11 להגשה עד 15.11' : 'תוכן הסילבוס, מיילים מהמרצה, טבלת מטלות…'}">${st.text}</textarea>
        </div>
        ${st.error ? html`<div class="banner" role="alert" style="--c: var(--orange)">${icon('alert')}<span>${st.error}</span></div>` : ''}
        <button type="button" class="btn btn-filled btn-block" data-imp="read-text">✨ סמי, תקרא את זה</button>
        <p class="fine">🔒 הקובץ נקרא אצלכם במכשיר ולא נשמר בשום מקום. חוברת או לוח זמנים של הפתוחה נקראים כולם במכשיר. בשאר המסמכים רק הטקסט נשלח ל-AI של סמי, שמחלץ ממנו את פרטי הקורס.</p>
        <details class="imp-own" ${st.ownAI ? 'open' : ''}>
            <summary>עם ה-AI שלי (ChatGPT, Claude, Gemini)</summary>
            <ol>
                <li>מעתיקים את ההנחיה: <button type="button" class="btn btn-tinted btn-sm" data-imp="copy-prompt">${icon('copy', 'icon-xs')}העתקה</button></li>
                <li>שולחים אותה ל-AI שלכם יחד עם הסילבוס</li>
                <li>מדביקים את התשובה בתיבה שלמעלה, ולוחצים "סמי, תקרא את זה"</li>
            </ol>
        </details>`;

    const degreeView = () => {
        const d = st.degree;
        const years = d.years ? [...new Set(d.years.map(y => y.year))] : [];
        const sections = (d.years || []).filter(y => y.years.includes(d.year) || y.year === d.year);
        return html`<div class="vstack gap-16">
            <button type="button" class="link-btn imp-back" data-imp="back">${icon('chevron-back', 'icon-sm')} חזרה</button>
            ${d.picked ? html`
                <div><div style="font-size:20px;font-weight:800">🎓 ${d.picked.name}</div><div class="muted">${termName(st.sem.term)} ${hebrewYear(st.sem.year)}</div></div>
                ${d.loading ? html`<div class="imp-wait"><span class="imp-spin"></span> מביא את תוכנית הלימודים…</div>` : ''}
                ${d.years && !years.length ? html`<div class="banner" style="--c: var(--orange)"><span>לא פורסמו קורסים למסלול הזה בסמסטר הזה.</span></div>` : ''}
                ${years.length ? html`<div class="segmented block" role="group" aria-label="שנת לימוד">${years.map(y => html`<button type="button" data-imp="degree-year" data-v="${y}" aria-pressed="${d.year === y}">שנה ${['', 'א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ז׳'][y] || y}</button>`)}</div>` : ''}
                ${sections.map(s => html`<div><div class="section-label">${s.title}${s.mandatory ? '' : ' · לא מסומן מראש'}</div>
                    <div class="list">${s.courses.map(c => html`<label class="row" style="cursor:pointer">
                        <span class="avatar sm" style="--c: var(--accent)">${courseEmoji(c)}</span>
                        <span class="row-main"><span class="row-title strong">${c.name}</span><span class="row-sub"><span class="tabular">${c.code}</span>${c.credits ? html`<span>${c.credits} נ״ז</span>` : ''}</span></span>
                        ${has(c.code) ? html`<span class="chip green">כבר אצלך</span>` : html`<input type="checkbox" class="imp-box" data-imp-degree="${c.code}" ${d.chosen.has(c.code) ? 'checked' : ''} aria-label="${c.name}">`}
                    </label>`)}</div></div>`)}
                <div class="imp-foot" id="imp-degree-foot">${degreeFoot()}</div>` : html`
                <div class="search">${icon('search', 'icon-sm')}<input type="search" id="imp-degree-q" value="${d.q}" placeholder="שם החוג, לדוגמה: תזונה" autocomplete="off" aria-label="חיפוש תואר" autofocus></div>
                <div id="imp-degree-results" aria-live="polite">${degreeResults()}</div>`}
            ${st.error ? html`<div class="banner" style="--c: var(--orange)">${icon('alert')}<span>${st.error}</span></div>` : ''}
        </div>`;
    };
    const degreeFoot = () => (st.degree.chosen.size ? html`<button type="button" class="btn btn-filled btn-block" data-imp="degree-fetch">המשך עם ${st.degree.chosen.size} קורסים</button>` : '');
    const degreeResults = () => {
        const d = st.degree;
        if (st.searching) return html`<div class="imp-wait"><span class="imp-spin"></span> מחפש…</div>`;
        if (!d.results) return '';
        if (!d.results.length) return html`<p class="muted" style="text-align:center">לא מצאתי חוג כזה. נסו מילה אחת מהשם.</p>`;
        return html`<div class="list">${d.results.slice(0, 30).map(r => html`<button type="button" class="row tappable" data-imp="degree-pick" data-id="${r.id}">
            <span class="row-main"><span class="row-title strong">${r.name}</span><span class="row-sub">${r.sub}</span></span>${icon('chevron-forward', 'chevron')}
        </button>`)}</div>`;
    };

    const loadingView = () => html`<div class="imp-loading" role="status">
        ${appMark('account-semi imp-bounce')}
        <h3>${st.busy}</h3>
        <p class="muted" id="imp-progress"></p>
    </div>`;

    // -------------------------------------------------------------- review

    const picksOf = d => (d.draft.fixedGroups ? d.draft.groups.filter(g => !d.off.has(g.id)).map(g => g.id) : Object.values(d.picks).filter(v => v && v !== LATER));
    /** Study-group choices; the hours can also be typed when the group isn't listed (registration closed). */
    const choicesOf = d => {
        const list = groupChoices(d.draft);
        if (needsGroup(d.draft) && !list.some(g => g.label === GROUP)) list.push({ label: GROUP, kind: 'meeting', options: [] });
        return list;
    };
    const manualGroup = d => (d.picks[GROUP] === MANUAL && d.manual.day !== '' && isValidTime(d.manual.time)
        ? { id: MANUAL, kind: 'meeting', label: GROUP, itemTitle: 'מפגש', code: '', teachers: '', dates: [], slots: [{ day: Number(d.manual.day), time: d.manual.time, endTime: isValidTime(d.manual.endTime) ? d.manual.endTime : '', location: '' }] } : null);
    /** The course this card will produce, after everything the student switched off. */
    const courseOf = d => {
        const manual = manualGroup(d);
        const draft = { ...d.draft, groups: manual ? [...d.draft.groups, manual] : d.draft.groups };
        for (const kind of ['assignments', 'exams', 'links']) draft[kind] = d.draft[kind].filter((_, i) => !d.off.has(`${kind}${i}`));
        if (d.off.has('meetings')) draft.meetings = [];
        if (d.off.has('units')) draft.units = [];
        return draftToCourse(draft, picksOf(d), st.adopt ? { ...app.state.semester, ...st.adopt } : app.state.semester);
    };

    /** Every date is behind us: a course already finished, or the wrong year's file. */
    const allPast = () => st.drafts.every(d => bookletIsOld(d.draft, today));
    /** The year is shown when it isn't obvious, as in last year's schedule. */
    const dateText = date => `${formatDate(date, 'weekdayShort')}${Math.abs(diffDays(today, date)) > 200 ? `/${date.slice(0, 4)}` : ''}`;

    const reviewView = () => {
        const dated = st.drafts.flatMap(d => { const c = courseOf(d); return [...c.meetings, ...c.assignments, ...c.exams].filter(i => i.date); });
        const past = dated.filter(i => i.date < today).length;
        const over = allPast();
        return html`<div class="vstack gap-16">
            <button type="button" class="link-btn imp-back" data-imp="back">${icon('chevron-back', 'icon-sm')} חזרה</button>
            <p class="muted" style="margin:0">${st.drafts.some(d => !d.draft.fixedGroups && choicesOf(d).length)
                ? 'כמעט סיימנו! בחרו את הקבוצות שלכם ובדקו שהכול נכון.' : 'הנה מה שמצאתי. כדאי להציץ ולוודא שהכול נכון.'}</p>
            ${st.failed?.length ? html`<div class="banner" style="--c: var(--orange)">${icon('alert')}<span>${st.failed.join(' · ')}</span></div>` : ''}
            ${st.drafts.map(draftCard)}
            ${st.semChoice ? html`<label class="hstack imp-opt"><input type="checkbox" class="imp-box" data-imp-sem ${st.adopt ? 'checked' : ''}> <span>להגדיר את הסמסטר באפליקציה: ${st.semChoice.name} (${formatDate(st.semChoice.startDate, 'short')}–${formatDate(st.semChoice.endDate, 'short')})</span></label>` : ''}
            ${past ? html`<label class="hstack imp-opt"><input type="checkbox" class="imp-box" data-imp-past ${st.pastDone ? 'checked' : ''}> <span>${over
                ? html`<strong>כבר סיימתי את הקורס הזה.</strong> כל התאריכים בקובץ עברו, אז הכול יסומן כבוצע, כולל כל הנושאים`
                : `לסמן כבוצע את מה שתאריכו עבר (${past === 1 ? 'פריט אחד' : `${past} מתוך ${dated.length}`}) ואת הנושאים מהשבועות שעברו`}</span></label>` : ''}
            <div class="imp-foot">${st.drafts.length === 1 && st.drafts[0].draft.needsBooklet
                ? html`<button type="button" class="btn btn-gray btn-block" data-imp="add">הוספה בלי לוח זמנים, אשלים אחר כך</button>`
                : html`<button type="button" class="btn btn-filled btn-block" data-imp="add">${st.drafts.length === 1 ? (st.drafts[0].target ? 'השלמת הקורס' : 'הוספת הקורס') : `הוספת ${st.drafts.length} קורסים`} 🎉</button>`}</div>
        </div>`;
    };

    /** Manual hours, and where the meeting dates come from. */
    const groupExtra = (d, i) => {
        const weeks = d.draft.meetingWeeks || [];
        const pick = d.picks[GROUP];
        const group = manualGroup(d) || d.draft.groups.find(g => g.id === pick);
        if (!needsGroup(d.draft) || group?.dates.length) return '';
        const skipped = group ? groupMeetings(weeks, group).skipped : [];
        return html`${pick === MANUAL ? html`<div class="form-grid keep imp-manual">
                <div class="field"><label for="imp-day${i}">יום</label><select class="input" id="imp-day${i}" data-imp-manual="day" data-i="${i}"><option value="" ${d.manual.day === '' ? 'selected' : ''} disabled>בחירה</option>${HEBREW_DAYS.slice(0, 6).map((n, k) => html`<option value="${k}" ${d.manual.day === String(k) ? 'selected' : ''}>${n}</option>`)}</select></div>
                <div class="field"><label for="imp-from${i}">משעה</label><input class="input" id="imp-from${i}" type="time" value="${d.manual.time}" data-imp-manual="time" data-i="${i}"></div>
                <div class="field"><label for="imp-to${i}">עד</label><input class="input" id="imp-to${i}" type="time" value="${d.manual.endTime}" data-imp-manual="endTime" data-i="${i}"></div>
            </div>` : ''}
            <div class="field-hint">${group ? `${weeks.length === 1 ? 'מפגש אחד' : `${groupMeetings(weeks, group).dates.length} מפגשים`}, לפי שבועות המפגשים בלוח הזמנים והשעות של הקבוצה. ייתכנו ביטולים ושינויים במהלך הסמסטר.` : `לפי לוח הזמנים יש מפגש בשבועות ${weeks.map(w => w.week).join(', ')}. היום והשעה נקבעים לפי הקבוצה.`}
            ${skipped.length ? ` ${skipped.map(s => formatDate(s.date, 'short')).join(', ')} נופל על חג, אז לא הוספתי אותו.` : ''}
            ${group?.extra ? ' זו קבוצת הנחיה מוגברת, וייתכנו בה מפגשים נוספים שלא מופיעים בלוח הזמנים.' : ''}</div>`;
    };

    /** Links that came out of a file are shown with their real address, like everything else it adds. */
    const fromDocument = draft => !!draft.fixedGroups;
    const linkHost = url => { try { const u = new URL(url); return u.hostname || u.pathname; } catch { return url; } };

    const draftCard = (d, i) => {
        const { draft } = d;
        const c = courseOf(d);
        const target = app.state.courses.find(x => x.id === d.target);
        const n = target ? courseAdditions(target, c, { replaceUnits: d.replaceUnits }) : c;
        const stat = (count, one, many) => (count ? html`<span class="chip gray">${count === 1 ? one : `${count} ${many}`}</span>` : '');
        return html`<article class="card imp-card">
            <div class="hstack gap-12">
                ${target ? html`<div class="avatar" style="--c: var(--accent)">${courseEmoji(target)}</div>` : emojiButton(draft, html`data-imp="emoji" data-i="${i}"`, { style: '--c: var(--accent)' })}
                <div class="row-main"><div class="row-title strong" style="font-size:17px">${draft.name}</div>
                    <div class="row-sub">${[draft.code, draft.credits && `${draft.credits} נ״ז`, c.instructor].filter(Boolean).join(' · ')}</div>
                    ${target ? '' : emojiLine(draft, html`data-imp="emoji" data-i="${i}"`)}</div>
                ${st.drafts.length > 1 ? html`<button type="button" class="btn-icon sm" data-imp="drop" data-i="${i}" aria-label="הסרת ${draft.name}">${icon('trash', 'icon-sm')}</button>` : ''}
            </div>
            ${bookletIsOld(draft, today) ? html`<div class="banner" role="alert" style="--c: var(--orange)">${icon('alert')}<span><strong>זה לוח זמנים של סמסטר שכבר נגמר</strong> (הסתיים ב-${formatDate(draft.semester.endDate, 'numeric')}). התאריכים בו לא יתאימו לסמסטר הנוכחי, אז כדאי לחפש את הקובץ החדש.</span></div>` : ''}
            ${draft.needsBooklet ? html`${bookletDrop('📘', 'צירוף חוברת או לוח זמנים', 'הפתוחה לא מפרסמת את השבועות והממ״נים בקטלוג. צרפו חוברת או קובץ לו״ז, וסמי ימלא הכול', i)}${whereBooklet}` : ''}
            ${draft.booklet && !draft.code && !d.target ? html`<div class="field"><label for="imp-which${i}">איזה קורס זה? לא כתוב בקובץ</label>
                <input class="input imp-need" id="imp-which${i}" data-imp-which="${i}" placeholder="מספר או שם הקורס, לדוגמה 20604" autocomplete="off" enterkeyhint="search"></div>` : ''}
            ${app.state.courses.length && (draft.fixedGroups || draft.booklet || d.target) ? html`<div class="field"><label>לאן להוסיף</label><select class="input" data-imp-target="${i}">
                <option value="">קורס חדש</option>${app.state.courses.map(x => html`<option value="${x.id}" ${d.target === x.id ? 'selected' : ''}>השלמה של "${x.name}"</option>`)}</select></div>` : ''}
            ${draft.fixedGroups ? draft.groups.map(g => html`<label class="hstack imp-opt"><input type="checkbox" class="imp-box" data-imp-off="${g.id}" data-i="${i}" ${d.off.has(g.id) ? '' : 'checked'}> <span>🗓️ ${g.label}: ${g.slots.map(slotText).join(', ')}, כל שבוע</span></label>`)
                : choicesOf(d).map(g => html`<div class="field"><label>${g.label}</label>${g.options.length === 1 && !g.options[0].ask && d.picks[g.label] === g.options[0].id
                    ? html`<div class="imp-single">${groupText(g.options[0])}</div>`
                    : html`<select class="input ${d.picks[g.label] ? '' : 'imp-need'}" data-imp-group="${g.label}" data-i="${i}">
                        <option value="" ${d.picks[g.label] ? '' : 'selected'} disabled>באיזו קבוצה אתם?</option>
                        ${g.options.map(o => html`<option value="${o.id}" ${d.picks[g.label] === o.id ? 'selected' : ''}>${groupText(o)}</option>`)}
                        ${g.label === GROUP && needsGroup(draft) ? html`<option value="${MANUAL}" ${d.picks[g.label] === MANUAL ? 'selected' : ''}>${g.options.length ? 'הקבוצה שלי לא ברשימה, ' : ''}אבחר יום ושעה</option>` : ''}
                        <option value="${LATER}" ${d.picks[g.label] === LATER ? 'selected' : ''}>עוד לא יודע/ת, בלי ${g.label}</option>
                    </select>`}${g.label === GROUP ? groupExtra(d, i) : ''}</div>`)}
            ${[['exams', '📝'], ['assignments', '📌']].map(([kind, emoji]) => draft[kind].map((x, j) => html`<label class="hstack imp-opt"><input type="checkbox" class="imp-box" data-imp-off="${kind}${j}" data-i="${i}" ${d.off.has(`${kind}${j}`) ? '' : 'checked'}>
                <span>${emoji} ${x.title}${x.moed ? ` · מועד ${x.moed}׳` : ''}${x.points ? ` · ${x.points} נק׳` : ''} <span class="muted">${x.date ? `${bookletIsOld(draft, today) ? `${formatDate(x.date, 'weekdayShort')}/${x.date.slice(0, 4)}` : dateText(x.date)}${x.time ? ` ${x.time}` : ''}` : 'בלי תאריך'}</span></span></label>`))}
            ${fromDocument(draft) ? draft.links.map((l, j) => html`<label class="hstack imp-opt"><input type="checkbox" class="imp-box" data-imp-off="links${j}" data-i="${i}" ${d.off.has(`links${j}`) ? '' : 'checked'}>
                <span>🔗 ${l.title} <span class="muted" dir="ltr">${linkHost(l.url)}</span></span></label>`) : ''}
            ${draft.units.length ? html`<div class="hstack"><label class="hstack imp-opt" style="flex:1"><input type="checkbox" class="imp-box" data-imp-off="units" data-i="${i}" ${d.off.has('units') ? '' : 'checked'}> <span>📚 ${draft.units.length === 1 ? 'נושא לימוד אחד' : `${draft.units.length} נושאי לימוד`}</span></label></div>
                <details class="imp-units"><summary>הצגת הנושאים</summary>
                <ol>${draft.units.map(u => html`<li>${u.title} <span class="faint">שבוע ${u.startWeek}${u.endWeek > u.startWeek ? `–${u.endWeek}` : ''}</span></li>`)}</ol></details>` : ''}
            ${target?.units.length && draft.booklet && !draft.estimatedUnits && draft.units.length ? html`<label class="hstack imp-opt"><input type="checkbox" class="imp-box" data-imp-replace="${i}" ${d.replaceUnits ? 'checked' : ''}> <span>🔁 להחליף את ${target.units.length} הנושאים שכבר בקורס בלוח השבועות מהקובץ</span></label>` : ''}
            <div class="course-dots">${target ? html`<span class="chip accent">יתווספו:</span>` : ''}${stat(n.meetings.length, 'מפגש אחד', 'מפגשים')}${stat(n.units.length, 'יחידה אחת', 'יחידות')}${stat(n.assignments.length, 'מטלה אחת', 'מטלות')}${stat(n.exams.length, 'בחינה אחת', 'בחינות')}${target && n.filled.length ? html`<span class="chip gray">מועדים ומשקלים ל-${n.filled.length} מטלות</span>` : ''}${c.minRequiredPoints ? html`<span class="chip gray">${c.minRequiredPoints} נק׳ מינימום לבחינה</span>` : ''}${c.grading.examWeight != null ? html`<span class="chip gray">בחינה ${c.grading.examWeight}%</span>` : ''}</div>
            ${n.moved?.length ? html`<div class="banner" style="--c: var(--orange)">${icon('alert')}<span>התאריך כאן שונה ממה שרשום אצלך: ${n.moved.map(m => `${m.title} (אצלך ${formatDate(m.from, 'short')}, כאן ${formatDate(m.to, 'short')})`).join(', ')}. לא אשנה אותו, אפשר לעדכן בדף הקורס.</span></div>` : ''}
            ${draft.scheduleOnly && st.raw ? html`<button type="button" class="link-btn" data-imp="use-ai" style="align-self:flex-start;font-size:13px">משהו לא נקרא נכון? לנסות עם ה-AI של סמי</button>` : ''}
            ${draft.notes.length ? html`<ul class="imp-notes">${draft.notes.map(x => html`<li>${x}</li>`)}</ul>` : ''}
        </article>`;
    };

    // -------------------------------------------------------------- actions

    async function search() {
        const id = ++searchId;
        const q = st.q.trim();
        st.error = '';
        const codes = parseCodes(q);
        if (codes.length > 1) { await addCodes(codes, id); return; }
        if (q.length < 2) { st.results = null; st.searching = false; partial('imp-results', resultsView()); return; }
        st.searching = true;
        partial('imp-results', resultsView());
        try {
            const found = await searchCourses(st.uni, q, st.sem);
            if (id !== searchId) return;
            st.results = found;
        } catch (e) {
            if (id !== searchId) return;
            st.results = e.notFound ? [] : null;
            st.error = e.notFound ? '' : e.message;
        }
        st.searching = false;
        partial('imp-results', resultsView());
    }

    /** Several numbers pasted at once go straight to the basket. */
    async function addCodes(codes, id) {
        st.searching = true;
        partial('imp-results', resultsView());
        const missing = [], found = new Map();
        await pool(codes, async code => {
            try {
                const d = await fetchDraft(st.uni, code, st.sem);
                found.set(code, { institution: st.uni, code: d.code, name: d.name });
            } catch { missing.push(code); }
        });
        if (id !== searchId) return;
        for (const c of codes.map(code => found.get(code)).filter(Boolean)) if (!has(c.code) && !st.basket.some(x => sameCode(x.code, c.code))) st.basket.push(c);
        st.searching = false;
        st.results = null;
        st.error = missing.length ? `לא מצאתי: ${missing.join(', ')}` : '';
        if (!missing.length) st.q = '';
        render();
    }

    async function searchDegree() {
        const id = ++searchId;
        const d = st.degree;
        st.error = '';
        if (d.q.trim().length < 2) { d.results = null; st.searching = false; partial('imp-degree-results', degreeResults()); return; }
        st.searching = true;
        partial('imp-degree-results', degreeResults());
        try {
            const found = await searchDegrees(d.q.trim(), st.sem);
            if (id !== searchId) return;
            d.results = found;
        } catch (e) {
            if (id !== searchId) return;
            st.error = e.message;
        }
        st.searching = false;
        if (st.error) render(); else partial('imp-degree-results', degreeResults());
    }

    function chooseYear(year) {
        const d = st.degree;
        d.year = year;
        d.chosen = new Set(d.years.filter(y => y.mandatory && y.years.includes(year)).flatMap(y => y.courses).filter(c => !has(c.code)).map(c => c.code));
    }

    async function pickDegree(id) {
        const d = st.degree;
        d.picked = d.results.find(r => String(r.id) === id);
        d.loading = true;
        st.error = '';
        render();
        try {
            d.years = await fetchDegree(d.picked.id, st.sem);
            if (d.years.length) chooseYear(d.years[0].year);
        } catch (e) { st.error = e.message; }
        d.loading = false;
        render();
    }

    async function pool(items, fn, size = 3) {
        const queue = [...items];
        await Promise.all(Array.from({ length: size }, async () => { while (queue.length && !closed) await fn(queue.shift()); }));
    }

    function loading(message) { st.step = 'loading'; st.busy = message; render(); }
    const progress = text => partial('imp-progress', html`${text}`);

    async function fetchAll(list, from) {
        loading(list.length === 1 ? 'מביא את הקורס…' : `מביא ${list.length} קורסים…`);
        const found = new Map(), failed = [];
        await pool(list, async b => {
            try { found.set(b.code, await fetchDraft(b.institution, b.code, st.sem)); } catch (e) { failed.push(`${b.name || b.code}: ${e.message}`); }
            progress(`${found.size + failed.length} מתוך ${list.length}`);
        });
        if (closed) return;
        if (!found.size) { st.step = from; st.error = failed[0] || 'משהו השתבש, נסו שוב'; render(); return; }
        st.back = from;
        review(list.map(b => found.get(b.code)).filter(Boolean), failed);
    }

    function review(drafts, failed = []) {
        failed = [...failed];
        st.failed = failed;
        st.drafts = drafts.map(draft => {
            const picks = {};
            if (!draft.fixedGroups) for (const g of groupChoices(draft)) picks[g.label] = g.options.length === 1 && !g.options[0].ask ? g.options[0].id : '';
            const existing = draft.code && has(draft.code);
            if (needsGroup(draft)) picks[GROUP] = '';
            const d = { draft, picks, off: new Set(), target: '', manual: { day: '', time: '', endTime: '' } };
            // Opened from a course's page: complete that course, unless the file names a different one.
            const opened = courseId && drafts.length === 1 ? app.state.courses.find(c => c.id === courseId) : null;
            const other = opened?.code && draft.code && !sameCode(opened.code, draft.code);
            if (other) failed.push(`הקובץ הזה הוא של "${draft.name}" (${draft.code}), לא של "${opened.name}"`);
            retarget(d, opened && !other ? courseId : existing?.id || '');
            return d;
        });
        // A student who never touched the chips still told us where: the course came from there.
        const from = drafts[0]?.institution;
        if (!app.state.semester.institution && !app.state.semester.custom && !app.state.courses.length && UNIVERSITIES[from]) setInstitution(app, from, `${st.sem.year}${st.sem.term}`);
        st.semChoice = semesterChoice();
        // Switch the app's semester by default only when no other course depends on the current one.
        const targets = st.drafts.map(d => d.target);
        st.adopt = st.semChoice && app.state.courses.every(c => targets.includes(c.id)) ? st.semChoice : null;
        // Usually it saves ticking off the weeks behind us; on last year's schedule it would complete everything.
        st.pastDone = !allPast();
        st.step = 'review';
        render();
        sheet.body.scrollTop = 0;
    }

    /** A course that already has meetings doesn't need the weekly schedule again. */
    function retarget(d, id) {
        d.target = id;
        const course = app.state.courses.find(c => c.id === id);
        const hasMeetings = !!course?.meetings.length;
        if (GROUP in d.picks && (!d.picks[GROUP] || d.picks[GROUP] === LATER)) d.picks[GROUP] = hasMeetings ? LATER : '';
        // Estimated topics give way to the booklet's real schedule, unless the student already ticked some.
        d.replaceUnits = !!d.draft.booklet && !d.draft.estimatedUnits && !!d.draft.units.length && !!course?.units.length && !course.units.some(u => app.state.progress[id]?.[u.id]?.done);
        // Without weeks in the file, the topics are the catalog's estimate: no use to a course that has topics.
        if (d.draft.estimatedUnits) { if (course?.units.length) d.off.add('units'); else d.off.delete('units'); }
        if (d.draft.fixedGroups) for (const g of d.draft.groups) { if (hasMeetings) d.off.add(g.id); else d.off.delete(g.id); }
    }

    /** Offer the courses' own semester when the app is set to a different one. */
    function semesterChoice() {
        const known = st.drafts.map(d => d.draft).filter(d => d.semester && !bookletIsOld(d, today));
        if (!known.length && st.drafts.some(d => bookletIsOld(d.draft, today))) return null;
        const cur = app.state.semester;
        // The student chose an institution or typed dates: a course from elsewhere keeps its own weeks instead.
        if (cur.custom || (cur.institution && known.some(d => d.institution !== cur.institution))) return null;
        const stated = st.drafts[0]?.draft.statedStart;
        if (!known.length) {
            if (!stated || app.state.courses.length || stated === cur.startDate || stated >= cur.endDate) return null;
            return { startDate: stated, endDate: cur.endDate, name: cur.name || 'הסמסטר שלי' };
        }
        const startDate = known.map(d => d.semester.startDate).sort()[0];
        // Courses of a later semester keep their own dates; they don't stretch this one.
        const endDate = known.filter(d => diffDays(startDate, d.semester.startDate) < 60).map(d => d.semester.endDate).sort().at(-1);
        // Prefer the dates the community catalog has for this institution.
        const official = app.catalog.index?.institutions.find(i => i.id === known[0].institution)?.semesters?.find(s => Math.abs(diffDays(s.startDate, startDate)) <= 7);
        const choice = {
            startDate: official?.startDate || startDate, endDate: official && official.endDate > endDate ? official.endDate : endDate,
            name: official?.name || `${termName(st.sem.term)} ${hebrewYear(st.sem.year)}`, institution: known[0].institution,
        };
        const same = Math.abs(diffDays(cur.startDate, choice.startDate)) <= 7 && Math.abs(diffDays(cur.endDate, choice.endDate)) <= 21;
        return same && (app.state.courses.length || cur.institution) ? null : choice;
    }

    /** @param forDraft  index of the reviewed course a booklet is being attached to */
    async function readFiles(files, forDraft = null) {
        const list = [...files].slice(0, 8);
        if (!list.length) return;
        const reviewing = forDraft === null ? null : st.drafts;
        st.error = '';
        loading(list.length === 1 ? 'קורא את הקובץ…' : `קורא ${list.length} קבצים…`);
        try {
            const docs = [];
            let shaky = false;
            for (const f of list) {
                const r = await readDocument(f, progress);
                if (closed) return;
                docs.push({ ...r, name: f.name || '' });
                if (r.ocr && r.confidence < 60) shaky = true;
            }
            // Files of one course (a schedule and its assignments) are read together.
            const about = context(reviewing?.[forDraft]);
            const codes = new Set(docs.map(d => courseCodeIn(d.text, d.name)).filter(Boolean));
            const sets = codes.size > 1 ? docs : [{ text: docs.map(d => d.text).join('\n\n'), rows: docs.flatMap(d => d.rows || []), name: docs.map(d => d.name).join(' ') }];
            const booklets = [], parts = [];
            for (const d of sets) {
                const booklet = parseBooklet(d, about);
                if (booklet) booklets.push(named(booklet, d, reviewing?.[forDraft])); else parts.push(d.text);
            }
            if (booklets.length) {
                st.raw = sets.length === 1 && !reviewing ? sets[0].text : '';
                await reviewBooklets(booklets, reviewing, parts.length ? ['בחלק מהקבצים לא מצאתי לוח זמנים, אז דילגתי עליהם. אפשר להעלות אותם בנפרד'] : []);
                return;
            }
            if (reviewing) throw new Error('לא מצאתי בקובץ הזה שבועות לימוד או מועדי הגשה. חפשו קובץ עם "לוח זמנים ופעילויות" או רשימת ממ״נים');
            const text = parts.join('\n\n').trim();
            if (text.length < MIN_SYLLABUS_CHARS) throw new Error('לא מצאתי טקסט בקובץ. אם זה צילום, נסו צילום ישר וברור יותר');
            await readText(text, shaky ? ['הצילום לא היה ברור במיוחד, אז כדאי לבדוק היטב את התאריכים'] : []);
        } catch (e) {
            if (!reviewing) { failFile(e); return; }
            if (closed) return;
            st.step = 'review';
            render();
            toast(e.message, { icon: 'alert', duration: 6000 });
        }
    }

    /** What is already known about the course, for schedules that leave it out. */
    function context(reviewed = null) {
        const course = app.state.courses.find(c => c.id === courseId);
        const official = app.catalog.index?.institutions.find(i => i.id === 'openu')?.semesters?.find(s => s.id === `${st.sem.year}${st.sem.term}`);
        return {
            openu: !!reviewed || (openu() && (!!courseId || st.uni === 'openu')),
            near: reviewed?.draft.semester?.startDate || course?.semesterStart || (st.uni === 'openu' && !courseId && official?.startDate) || app.state.semester.startDate,
        };
    }

    /** A schedule without a course number belongs to the course it was attached to, or one it mentions. */
    function named(booklet, { text, name = '' }, reviewed = null) {
        if (booklet.code) return booklet;
        const course = reviewed?.draft || app.state.courses.find(c => c.id === courseId)
            || app.state.courses.find(c => c.institution === 'openu' && c.name.length > 4 && `${name} ${text}`.includes(c.name));
        return course?.code ? { ...booklet, code: course.code, name: course.name } : booklet;
    }

    /** The student says which course an unnamed schedule belongs to: a number, a name, or one of theirs. */
    async function identify(d, q) {
        q = q.trim();
        if (!q) return;
        toast('מחפש את הקורס בקטלוג…', { icon: 'search', duration: 1500 });
        const sem = d.draft.term || st.sem;
        try {
            const code = parseCodes(q)[0] || (await searchCourses('openu', q, sem))[0]?.code;
            if (!code) throw new Error();
            const catalog = await fetchDraft('openu', code, sem);
            d.draft = mergeBooklet({ ...d.draft, code: catalog.code }, catalog);
            if (needsGroup(d.draft) && !(GROUP in d.picks)) d.picks[GROUP] = '';
            if (!d.target && has(code)) retarget(d, has(code).id);
        } catch {
            if (closed) return;
            if (!d.target) {
                if (/^[\d\s-]+$/.test(q)) { toast('לא מצאתי קורס עם המספר הזה', { icon: 'alert' }); return; }
                d.draft = { ...d.draft, name: q };
                toast(`לא מצאתי בקטלוג, אז הקורס ייקרא "${q}"`, { icon: 'alert' });
            }
        }
        if (!closed) keepScroll();
    }
    const keepScroll = () => { const top = sheet.body.scrollTop; render(); sheet.body.scrollTop = top; };

    /** Booklets need no AI and no account. The catalog adds the official name and credits when it answers. */
    async function reviewBooklets(booklets, reviewing = null, failed = []) {
        progress('משלים פרטים מהקטלוג');
        const drafts = await Promise.all(booklets.map(async b => {
            if (!b.code) return b;
            const sem = b.term || st.sem;
            const wait = new Promise(resolve => { setTimeout(() => resolve(null), 8000); });
            return mergeBooklet(b, await Promise.race([fetchDraft('openu', b.code, sem).catch(() => null), wait]));
        }));
        if (closed) return;
        for (const b of drafts) b.emoji ||= reviewing?.find(d => sameCode(d.draft.code, b.code))?.draft.emoji || '';
        if (drafts[0].term) st.sem = drafts[0].term;
        const others = (reviewing || []).map(d => d.draft).filter(d => !drafts.some(b => sameCode(b.code, d.code)));
        // Attached to one course but written for another: say so, and keep both.
        if (reviewing && others.length === reviewing.length) failed = [...failed, `הקובץ שצורף הוא של ${drafts.map(b => `"${b.name}"`).join(', ')}, אז הוספתי אותו כקורס נפרד`];
        if (!reviewing) st.back = 'start';
        review([...others, ...drafts], failed);
    }

    function failFile(e) {
        if (closed) return;
        st.step = 'start';
        st.tab = 'file';
        st.error = e.message;
        render();
    }

    function askSignIn(then) {
        toast('קריאת סילבוס דורשת התחברות עם Google (חינם)', { icon: 'cloud', duration: 4500 });
        signInSheet(app, { then });
    }

    async function readText(text, notes = [], { ai = false } = {}) {
        const kind = classifyPaste(text);
        if (kind === 'codes' && !courseId) { st.step = 'start'; st.tab = 'uni'; st.q = text.trim(); render(); search(); return; }
        try {
            let drafts;
            if (kind === 'json') {
                drafts = draftsFromAI(extractJSON(text), { semester: app.state.semester }).filter(d => !draftIsEmpty(d) || d.code);
                if (!drafts.length) throw new Error('לא מצאתי פרטי קורס בתשובה שהודבקה');
            } else {
                if (text.trim().length < MIN_SYLLABUS_CHARS) throw new Error('צריך קצת יותר טקסט כדי לזהות קורס');
                const source = pasted?.text === text ? pasted : { text };
                const booklet = ai ? null : parseBooklet(source, context());
                if (booklet) { st.raw = text; loading('קורא את לוח הזמנים…'); await reviewBooklets([named(booklet, source)]); return; }
                if (!app.sync.status().signedIn) { st.text = text; askSignIn(() => readText(text, notes, { ai })); return; }
                loading('סמי קורא את הסילבוס… 🤓');
                progress('זה לוקח בערך 15 שניות');
                const long = text.length > MAX_SYLLABUS_CHARS;
                const res = await app.sync.readSyllabus(condense(text), app.state.semester.startDate);
                drafts = res.drafts;
                if (long || res.truncated) notes = [...notes, 'המסמך ארוך מאוד, אז קראתי רק את החלקים עם מועדים ומטלות'];
            }
            if (closed) return;
            drafts.forEach(d => { d.notes = [...notes, ...d.notes]; });
            st.back = 'start';
            review(drafts);
        } catch (e) { failFile(e); }
    }

    function add() {
        const missing = st.drafts.findIndex(d => !d.draft.fixedGroups && Object.values(d.picks).some(v => v === ''));
        if (missing >= 0) {
            const el = sheet.body.querySelector('.imp-need');
            el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            el?.focus({ preventScroll: true });
            toast('חסרה בחירת קבוצה. אפשר גם "עוד לא יודע/ת"', { icon: 'alert' });
            return;
        }
        if (st.drafts.some(d => d.picks[GROUP] === MANUAL && !manualGroup(d))) {
            sheet.body.querySelector('.imp-manual')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            toast('חסרים היום ושעת ההתחלה של קבוצת הלימוד', { icon: 'alert' });
            return;
        }
        const unnamed = st.drafts.findIndex(d => d.draft.booklet && !d.target && !d.draft.code && d.draft.name === 'קורס חדש');
        if (unnamed >= 0) {
            const el = sheet.body.querySelector(`#imp-which${unnamed}`);
            el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            el?.focus({ preventScroll: true });
            toast('כתבו איזה קורס זה', { icon: 'alert' });
            return;
        }
        const fresh = st.drafts.filter(d => !d.target);
        const completing = st.drafts.filter(d => d.target);
        const base = app.state.courses.length;
        const courses = fresh.map((d, i) => ({ ...courseOf(d), color: COURSE_COLORS[(base + i) % COURSE_COLORS.length] }));
        const updates = completing.map(d => ({ courseId: d.target, course: courseOf(d), replaceUnits: d.replaceUnits && !d.off.has('units') }));
        const past = sheet.body.querySelector('[data-imp-past]');
        const label = courses.length === 1 && !updates.length ? `הוספת "${courses[0].name}"` : 'הוספת קורסים';
        const { ids, completed } = app.actions.importCourses({ schemaVersion: SCHEMA_VERSION, courses }, {
            updates, semester: st.adopt, pastDone: past && st.pastDone ? today : null, label,
        });
        app.alignSemester({ quiet: true });
        sheet.close();
        confetti(null, { big: courses.length > 1, count: 30, emoji: ['🎓', '✨', ...courses.map(courseEmoji)] });
        const text = ids.length > 1 ? `${ids.length} קורסים נוספו. איזה כיף! 🎉` : ids.length ? `"${courses[0].name}" נוסף 🎉` : completed ? 'הקורס הושלם 🎉' : 'הכול כבר היה בקורס';
        toast(text, { duration: 6000, action: { label: 'בטל', onClick: () => app.undo() } });
        if (ids.length + updates.length === 1) app.navigate(`course/${ids[0] || updates[0].courseId}`);
        else app.navigate('courses');
    }

    // -------------------------------------------------------------- events

    const on = {
        tab(el) { st.tab = el.dataset.v; st.error = ''; render(); },
        'switch-uni'() { st.pickUni = true; render(); },
        uni(el) {
            st.uni = el.dataset.v;
            // The first choice is the student's institution, and the app remembers it.
            if (!app.state.semester.institution && !app.state.semester.custom) setInstitution(app, st.uni);
            st.results = null; st.error = '';
            st.basket = st.basket.filter(b => b.institution === st.uni);
            render();
            if (st.q) search();
        },
        other() { st.tab = 'file'; st.error = ''; render(); toast('אין חיפוש ישיר במוסד הזה, אבל סמי יודע לקרוא את הסילבוס 📄', { duration: 4500 }); },
        term(el) { st.sem = { ...st.sem, term: el.dataset.v }; st.results = null; st.error = ''; st.basket = []; render(); if (st.q) search(); },
        pick(el) {
            const r = st.results.find(x => x.code === el.dataset.code);
            const i = st.basket.findIndex(b => b.code === r.code);
            if (i >= 0) st.basket.splice(i, 1); else st.basket.push(r);
            partial('imp-results', resultsView());
            partial('imp-basket', basketView());
            sheet.body.querySelector(`[data-imp="pick"][data-code="${r.code}"]`)?.focus({ preventScroll: true });
        },
        unpick(el) { st.basket = st.basket.filter(b => b.code !== el.dataset.code); partial('imp-results', resultsView()); partial('imp-basket', basketView()); },
        fetch() { fetchAll(st.basket, 'start'); },
        degree() { st.step = 'degree'; st.error = ''; st.degree = { q: '', results: null, picked: null, years: null, year: 1, chosen: new Set() }; render(); },
        'degree-pick'(el) { pickDegree(el.dataset.id); },
        'degree-year'(el) { chooseYear(Number(el.dataset.v)); render(); },
        'degree-fetch'() {
            const all = st.degree.years.flatMap(y => y.courses);
            fetchAll([...st.degree.chosen].map(code => all.find(c => c.code === code)), 'degree');
        },
        back() {
            st.error = '';
            if (st.step === 'review') st.step = st.back || 'start';
            else if (st.step === 'degree' && st.degree.picked) st.degree = { ...st.degree, picked: null, years: null };
            else st.step = 'start';
            render();
        },
        drop(el) { st.drafts.splice(Number(el.dataset.i), 1); render(); },
        emoji(el) { const d = st.drafts[Number(el.dataset.i)]; emojiSheet(d.draft, emoji => { d.draft = { ...d.draft, emoji }; keepScroll(); }); },
        'use-ai'() { readText(st.raw, [], { ai: true }); },
        'read-text'() { st.text = sheet.body.querySelector('#imp-text').value; st.error = ''; readText(st.text.trim() === pasted?.text.trim() ? pasted.text : st.text); },
        async 'copy-prompt'() { st.ownAI = true; toast(await copyText(manualPrompt(today)) ? 'ההנחיה הועתקה. שלחו אותה ל-AI שלכם עם הסילבוס' : 'ההעתקה נכשלה', { icon: 'copy', duration: 4500 }); },
        add,
    };

    sheet.body.addEventListener('click', e => {
        const el = e.target.closest('[data-imp]');
        if (el && !el.disabled) { e.preventDefault(); on[el.dataset.imp]?.(el); }
    });
    sheet.body.addEventListener('input', e => {
        if (e.target.id === 'imp-q') {
            st.q = e.target.value;
            clearTimeout(timer);
            timer = setTimeout(search, 450);
        } else if (e.target.id === 'imp-degree-q') {
            st.degree.q = e.target.value;
            clearTimeout(timer);
            timer = setTimeout(searchDegree, 450);
        } else if (e.target.id === 'imp-text') st.text = e.target.value;
    });
    // Tables copied from a course site or Word keep their cells.
    sheet.body.addEventListener('paste', e => {
        const source = e.target.id === 'imp-text' && e.clipboardData?.getData('text/html');
        if (!source || !/<t[dh][\s>]/i.test(source)) return;
        const doc = readHTML(source);
        if (doc.rows.length < 2) return;
        e.preventDefault();
        const t = e.target;
        t.setRangeText(doc.text, t.selectionStart, t.selectionEnd, 'end');
        st.text = t.value;
        pasted = { text: t.value, rows: doc.rows };
    });
    sheet.body.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.dataset.impWhich !== undefined) { e.preventDefault(); e.target.blur(); return; }
        if (e.key !== 'Enter' || !['imp-q', 'imp-degree-q'].includes(e.target.id)) return;
        e.preventDefault();
        clearTimeout(timer);
        if (e.target.id === 'imp-q') search(); else searchDegree();
    });
    sheet.body.addEventListener('change', e => {
        const t = e.target;
        const d = st.drafts[Number(t.dataset.i ?? t.dataset.impTarget)];
        if (t.matches('[data-imp-file]')) { readFiles(t.files, t.dataset.for ? Number(t.dataset.for) : null); return; }
        if (t.dataset.impDegree) {
            if (t.checked) st.degree.chosen.add(t.dataset.impDegree); else st.degree.chosen.delete(t.dataset.impDegree);
            partial('imp-degree-foot', degreeFoot());
            return;
        }
        if (t.matches('[data-imp-past]')) { st.pastDone = t.checked; return; }
        if (t.matches('[data-imp-sem]')) st.adopt = t.checked ? st.semChoice : null;
        else if (t.dataset.impManual) d.manual[t.dataset.impManual] = t.value;
        else if (t.dataset.impReplace) st.drafts[Number(t.dataset.impReplace)].replaceUnits = t.checked;
        else if (t.dataset.impGroup) d.picks[t.dataset.impGroup] = t.value;
        else if (t.dataset.impOff) { if (t.checked) d.off.delete(t.dataset.impOff); else d.off.add(t.dataset.impOff); }
        else if (t.dataset.impWhich !== undefined) { identify(st.drafts[Number(t.dataset.impWhich)], t.value); return; }
        else if (t.dataset.impTarget !== undefined) {
            retarget(d, t.value);
            const code = app.state.courses.find(c => c.id === t.value)?.code;
            if (code && d.draft.booklet && !d.draft.code) { identify(d, code); return; }
        }
        else return;
        keepScroll();
    });
    for (const type of ['dragover', 'dragleave', 'drop']) {
        sheet.el.addEventListener(type, e => {
            if (st.step !== 'start' || ![...(e.dataTransfer?.types || [])].includes('Files')) return;
            e.preventDefault();
            sheet.body.querySelector('#imp-drop')?.classList.toggle('over', type === 'dragover');
            if (type === 'drop') { st.tab = 'file'; readFiles(e.dataTransfer.files); }
        });
    }

    render();
    return sheet;
}
