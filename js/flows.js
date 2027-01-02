// Multi-step user flows: AI export, calendar, backup/import, sync & template links,
// catalog (preview / add / update), degree programs, community sharing, snapshots.
import { html, colorVar, setHTML } from './ui/html.js';
import { icon } from './ui/icons.js';
import { openSheet, alertDialog, confirmDialog, toast, openMenu, closeAllSheets } from './ui/overlay.js';
import { formData } from './ui/events.js';
import { computeWeeklyPlan } from './core/planner.js';
import { buildAgentMarkdown, buildAgentJSON } from './core/agent.js';
import { buildICS } from './core/ics.js';
import { encodeSyncHash, encodeTemplateHash, sizeLabel } from './core/share.js';
import { normalizeState, exportCourseFile, SCHEMA_VERSION } from './core/schema.js';
import { formatDate, todayISO } from './core/dates.js';
import { isObj } from './core/util.js';
import { loadCatalog, fetchCatalogCourse, programById, courseById, institutionOf, semesterOf, findUpdates } from './services/catalog.js';
import { APP_URL, REPO_URL } from './config.js';
import { courseSheet, taskSheet, itemSheet } from './ui/forms.js';
import { emojiSheet, emojiButton, emojiLine } from './ui/emoji.js';
import { courseEmoji } from './core/emoji.js';
import { confetti } from './ui/fun.js';
import { importSheet } from './ui/import.js';

// ------------------------------------------------------------------ helpers

export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    }
}

export function download(filename, content, type = 'application/json') {
    const blob = new Blob([content], { type: `${type};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function appBaseUrl() {
    return location.protocol.startsWith('http') ? location.origin + location.pathname : APP_URL;
}

async function shareOrCopy(url, title) {
    if (navigator.share && matchMedia('(max-width: 860px)').matches) {
        try { await navigator.share({ title, url }); return 'shared'; } catch { /* cancelled */ }
    }
    return (await copyText(url)) ? 'copied' : 'failed';
}

function pickFile(accept = '.json,application/json') {
    return new Promise(resolve => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.onchange = () => resolve(input.files[0] || null);
        input.click();
    });
}

// ------------------------------------------------------------------ AI

export function createFlows(app) {
    const { actions } = app;

    const flows = {
        async aiCopy() {
            const md = buildAgentMarkdown(computeWeeklyPlan(app.state, app.now()));
            if (await copyText(md)) toast('הועתק. הדביקו בצ׳אט עם הסוכן', { icon: 'sparkles', color: 'var(--indigo)' });
            else toast('ההעתקה נכשלה', { icon: 'alert', color: 'var(--red)' });
        },

        aiPreview() {
            const md = buildAgentMarkdown(computeWeeklyPlan(app.state, app.now()));
            const sheet = openSheet({
                title: 'תמונת מצב לסוכן AI',
                size: 'wide',
                cancel: 'סגירה',
                done: false,
                body: html`
                    <p class="muted" style="font-size:14px;margin-bottom:12px">זה הטקסט שיועתק. אין בו פרטים מזהים, רק הקורסים, המועדים וההתקדמות. מדביקים ב-ChatGPT, Claude או Gemini.</p>
                    <pre class="code-preview">${md}</pre>
                    <div class="hstack wrap mt-16">
                        <button class="btn btn-filled" data-flow="copy">${icon('copy', 'icon-sm')}העתקה</button>
                        <button class="btn btn-gray" data-flow="json">${icon('code', 'icon-sm')}הורדת JSON</button>
                    </div>`,
            });
            sheet.body.addEventListener('click', e => {
                const b = e.target.closest('[data-flow]');
                if (!b) return;
                if (b.dataset.flow === 'copy') flows.aiCopy();
                else flows.aiJSON();
            });
        },

        aiJSON() {
            const plan = computeWeeklyPlan(app.state, app.now());
            download(`weekly-plan-${plan.today}.json`, JSON.stringify(buildAgentJSON(plan, app.state), null, 2));
            toast('הקובץ ירד');
        },

        // -------------------------------------------------------------- calendar
        exportICS() {
            const sheet = openSheet({
                title: 'ייצוא ליומן',
                done: 'הורדה',
                size: 'narrow',
                body: html`<form class="form" data-sheet-form>
                    <div class="list">
                        ${[['meetings', 'מפגשים ושיעורים'], ['assignments', 'מועדי הגשה (עם תזכורת יום לפני)'], ['exams', 'בחינות (עם תזכורת 3 ימים לפני)']].map(([k, l]) => html`
                            <label class="row" style="cursor:pointer"><span class="row-main">${l}</span><input type="checkbox" name="${k}" checked style="width:20px;height:20px;accent-color:var(--accent)"></label>`)}
                    </div>
                    <p class="muted" style="font-size:13px">ב-Google Calendar: הגדרות ← ייבוא וייצוא ← ייבוא. ב-iPhone פשוט פותחים את הקובץ.</p>
                </form>`,
                onDone: () => {
                    const d = formData(sheet.body.querySelector('form'));
                    download(`semi-${todayISO(app.now())}.ics`, buildICS(app.state, { ...d, now: app.now() }), 'text/calendar');
                    toast('קובץ היומן ירד', { icon: 'calendar' });
                },
            });
        },

        // -------------------------------------------------------------- backup & import
        exportBackup() {
            download(`semi-backup-${todayISO(app.now())}.json`, JSON.stringify(app.state, null, 2));
            toast('קובץ הגיבוי ירד');
        },

        async importFile() {
            const file = await pickFile();
            if (!file) return;
            let data;
            try {
                data = JSON.parse(await file.text());
            } catch {
                await alertDialog({ title: 'הקובץ לא תקין', message: 'זה לא קובץ JSON תקין.', buttons: [{ label: 'אישור', value: true, style: 'primary' }] });
                return;
            }
            flows.importData(data);
        },

        /** Decide what an imported JSON is: full backup, list of courses, or one course. */
        async importData(data) {
            const isCourse = isObj(data) && typeof data.name === 'string' && ['units', 'meetings', 'assignments', 'exams'].some(k => Array.isArray(data[k]));
            if (isCourse) {
                const id = actions.addCourse(data, { label: `ייבוא "${data.name}"` });
                closeAllSheets();
                toast(`"${data.name}" נוסף`, { action: { label: 'פתח', onClick: () => app.navigate(`course/${id}`) } });
                return;
            }
            const incoming = normalizeState(data);
            if (!incoming.courses.length) {
                await alertDialog({ title: 'לא נמצאו קורסים בקובץ', buttons: [{ label: 'אישור', value: true, style: 'primary' }] });
                return;
            }
            flows.offerMergeOrReplace(incoming, { title: 'ייבוא גיבוי', source: 'הקובץ', withProgress: true });
        },

        async offerMergeOrReplace(incoming, { title, source, withProgress }) {
            const local = app.state;
            const isBackup = isObj(incoming) && incoming.schemaVersion === SCHEMA_VERSION;
            if (!local.courses.length && !local.tasks.length) {
                actions.replaceAll(incoming, title);
                toast(`נטענו ${incoming.courses.length} קורסים`);
                app.navigate('today');
                return;
            }
            const choice = await alertDialog({
                title,
                message: `ב${source} יש ${incoming.courses.length} קורסים${withProgress ? ' עם ההתקדמות שלהם' : ''}. אצלך כרגע ${local.courses.length}. מה לעשות?`,
                buttons: [
                    { label: 'מיזוג (מומלץ)', value: 'merge', style: 'primary' },
                    { label: 'החלפת כל הנתונים', value: 'replace', style: 'destructive' },
                    { label: 'ביטול', value: null, style: 'cancel' },
                ],
            });
            if (choice === 'merge') {
                actions.mergeFrom(incoming, `${title} (מיזוג)`);
                toast('הנתונים מוזגו. גיבוי של המצב הקודם נשמר', { action: { label: 'בטל', onClick: () => app.undo() } });
            } else if (choice === 'replace') {
                actions.replaceAll(incoming, `${title} (החלפה)`);
                toast('הנתונים הוחלפו. גיבוי של המצב הקודם נשמר', { action: { label: 'בטל', onClick: () => app.undo() } });
            }
            void isBackup;
        },

        // -------------------------------------------------------------- links
        async syncLink() {
            const url = `${appBaseUrl()}#${encodeSyncHash(app.state)}`;
            const result = await shareOrCopy(url, 'סמי: סנכרון');
            if (result === 'copied') toast(`קישור הסנכרון הועתק (${sizeLabel(url.length)}). פתחו אותו במכשיר השני`, { icon: 'link', duration: 4500 });
        },

        shareTemplate() {
            const courses = app.state.courses;
            const sheet = openSheet({
                title: 'שיתוף הסמסטר כתבנית',
                done: 'העתקת קישור',
                body: html`<form class="form" data-sheet-form>
                    <p class="muted" style="font-size:14px">הקישור כולל את הקורסים, המפגשים, היחידות והמטלות, אבל <strong>לא</strong> את הסימונים והציונים שלך. מושלם לקבוצת הוואטסאפ של המחזור.</p>
                    <div class="field"><label>שם (יופיע למי שפותח)</label><input class="input" name="name" value="${app.state.semester.name || ''}" placeholder="לדוגמה: מדעי המחשב, שנה ב׳, סמסטר א׳"></div>
                    <div class="list">${courses.map(c => html`<label class="row" style="cursor:pointer">
                        <span class="dot" style="${colorVar(c.color)}"></span><span class="row-main">${courseEmoji(c)} ${c.name}</span>
                        <input type="checkbox" name="courses" value="${c.id}" checked style="width:20px;height:20px;accent-color:var(--accent)">
                    </label>`)}</div>
                </form>`,
                onDone: async () => {
                    const d = formData(sheet.body.querySelector('form'));
                    const ids = d.courses || [];
                    if (!ids.length) return false;
                    const url = `${appBaseUrl()}#${encodeTemplateHash(app.state, { name: d.name.trim(), courseIds: ids })}`;
                    const r = await shareOrCopy(url, d.name || 'סמי');
                    if (r === 'copied') toast(`הקישור הועתק (${sizeLabel(url.length)})`, { icon: 'link' });
                },
            });
        },

        /** Handle #sync3= / #sync= / #template= when the app opens. */
        async handleIncoming(decoded) {
            if (decoded.type === 'error') {
                await alertDialog({ title: 'לא ניתן לפתוח את הקישור', message: decoded.error, buttons: [{ label: 'אישור', value: true, style: 'primary' }] });
                return;
            }
            if (decoded.type === 'sync') {
                flows.offerMergeOrReplace(decoded.state, { title: 'קישור סנכרון', source: 'קישור', withProgress: true });
                return;
            }
            // template
            const t = decoded.state;
            const sheet = openSheet({
                title: decoded.name || 'סמסטר משותף',
                done: 'הוספה',
                body: html`<form class="form" data-sheet-form>
                    <p class="muted" style="font-size:14px">מישהו שיתף איתך ${t.courses.length} קורסים מוכנים. בוחרים מה להוסיף:</p>
                    <div class="list">${t.courses.map(c => html`<label class="row" style="cursor:pointer">
                        <span class="dot" style="${colorVar(c.color)}"></span>
                        <span class="row-main"><span class="row-title">${courseEmoji(c)} ${c.name}</span><span class="row-sub">${c.units.length} יחידות · ${c.assignments.length} מטלות · ${c.meetings.length} מפגשים</span></span>
                        <input type="checkbox" name="courses" value="${c.id}" checked style="width:20px;height:20px;accent-color:var(--accent)">
                    </label>`)}</div>
                    <label class="hstack" style="gap:10px;font-size:14px"><input type="checkbox" name="setSemester" ${!app.state.courses.length || app.state.semester.endDate < todayISO(app.now()) ? 'checked' : ''}> להגדיר תאריכי סמסטר ${formatDate(t.semester.startDate, 'short')}–${formatDate(t.semester.endDate, 'short')}</label>
                    ${todayISO(app.now()) > t.semester.startDate ? html`<label class="hstack" style="gap:10px;font-size:14px"><input type="checkbox" name="pastDone" checked> לסמן כבוצע את כל מה שכבר עבר</label>` : ''}
                </form>`,
                onDone: () => {
                    const d = formData(sheet.body.querySelector('form'));
                    const ids = new Set(d.courses || []);
                    if (!ids.size) return false;
                    const subset = { ...t, courses: t.courses.filter(c => ids.has(c.id)) };
                    const added = actions.addCoursesFrom(subset, { semester: d.setSemester ? { startDate: t.semester.startDate, endDate: t.semester.endDate, name: t.semester.name || decoded.name } : null, label: 'הוספת קורסים מתבנית', pastDone: d.pastDone ? todayISO(app.now()) : null });
                    toast(added ? `נוספו ${added} קורסים 🎉` : 'הקורסים האלה כבר אצלך', { action: added ? { label: 'בטל', onClick: () => app.undo() } : null });
                    app.navigate('today');
                },
            });
        },

        // -------------------------------------------------------------- catalog
        async catalogPreview(id) {
            const index = app.catalog.index || await loadCatalog().catch(() => null);
            const entry = courseById(index, id);
            if (!entry) { toast('הקורס לא נמצא במאגר', { icon: 'alert', color: 'var(--red)' }); return; }
            const inst = institutionOf(index, entry.institution);
            const sem = semesterOf(index, entry);
            const added = app.state.courses.some(c => c.source?.catalogId === id);
            const chosen = { name: entry.name, emoji: entry.emoji || '' };
            const face = () => html`${added ? html`<div class="avatar lg" style="${colorVar(entry.color)}">${courseEmoji(entry)}</div>` : emojiButton(chosen, html`data-preview-emoji`, { size: 'lg', style: colorVar(entry.color) })}
                <div>
                    <div style="font-size:20px;font-weight:700">${entry.name}</div>
                    <div class="muted">${[entry.code, entry.group].filter(Boolean).join(' · ')}</div>
                    ${added ? '' : emojiLine({ ...chosen, emoji: chosen.emoji === entry.emoji ? '' : chosen.emoji, name: entry.name }, html`data-preview-emoji`)}
                </div>`;
            const sheet = openSheet({
                title: entry.name,
                cancel: 'סגירה',
                done: added ? false : 'הוספה',
                body: html`<div class="vstack gap-16">
                    <div class="hstack gap-12" id="preview-face">${face()}</div>
                    <div class="list">
                        <div class="row"><span class="muted" style="width:90px">מוסד</span><span class="row-main">${inst?.name || entry.institution}</span></div>
                        ${sem ? html`<div class="row"><span class="muted" style="width:90px">סמסטר</span><span class="row-main">${sem.name} (${formatDate(sem.startDate, 'short')}–${formatDate(sem.endDate, 'short')})</span></div>` : ''}
                        ${entry.instructor ? html`<div class="row"><span class="muted" style="width:90px">מרצה</span><span class="row-main">${entry.instructor}</span></div>` : ''}
                        ${entry.time ? html`<div class="row"><span class="muted" style="width:90px">זמנים</span><span class="row-main">${entry.time}</span></div>` : ''}
                    </div>
                    <div class="grid grid-4 keep">${[['יחידות', entry.counts.units, 'var(--blue)'], ['מטלות', entry.counts.assignments, 'var(--orange)'], ['מפגשים', entry.counts.meetings, 'var(--teal)'], ['בחינות', entry.counts.exams, 'var(--red)']].map(([l, n, c]) => html`
                        <div class="card" style="padding:12px;text-align:center"><div class="card-value" style="color:${c};margin:0;font-size:24px">${n}</div><div class="card-sub">${l}</div></div>`)}</div>
                    ${added ? html`<div class="banner" style="--c: var(--green)">${icon('check')}הקורס כבר אצלך.</div>` : ''}
                    <p class="muted" style="font-size:12px">נתרם על ידי סטודנטים. ייתכנו אי-דיוקים, אז כדאי לבדוק מול הסילבוס הרשמי.</p>
                </div>`,
                onDone: () => flows.catalogAdd(id, { emoji: chosen.emoji === (entry.emoji || '') ? '' : courseEmoji(chosen) }),
            });
            sheet.body.addEventListener('click', e => {
                if (e.target.closest('[data-preview-emoji]')) emojiSheet(chosen, emoji => { chosen.emoji = emoji; setHTML(sheet.body.querySelector('#preview-face'), face()); });
            });
            return sheet;
        },

        async catalogAdd(id, { quiet = false, emoji = '' } = {}) {
            const index = app.catalog.index || await loadCatalog();
            const entry = courseById(index, id);
            if (!entry) return null;
            if (app.state.courses.some(c => c.source?.catalogId === id)) { toast('הקורס כבר אצלך'); return null; }
            try {
                const first = !app.state.courses.length;
                const sem = semesterOf(index, entry);
                // First course from the student's institution (or from any, when none was chosen): adopt its semester.
                const cur = app.state.semester;
                if (first && sem && !cur.custom && [undefined, '', entry.institution].includes(cur.institution)) actions.setSemester({ startDate: sem.startDate, endDate: sem.endDate, name: sem.name, institution: entry.institution });
                const raw = await fetchCatalogCourse(index, entry, app.state.semester.startDate);
                const courseId = actions.addCourse({ ...raw, ...(emoji ? { emoji } : {}) }, { label: `הוספת "${entry.name}" מהמאגר` });
                app.alignSemester({ quiet: true });
                confetti(null, { count: 30, emoji: [emoji || courseEmoji(entry), '✨'] });
                const today = todayISO(app.now());
                const hasPast = [...(raw.meetings || []), ...(raw.assignments || [])].some(i => i.date && i.date < today);
                if (!quiet) {
                    toast(`"${entry.name}" נוסף`, hasPast
                        ? { duration: 7000, action: { label: 'לסמן מה שעבר', onClick: () => { const n = actions.markPastDone([courseId], todayISO(app.now())); toast(`${n} פריטים סומנו כבוצעו`, { icon: 'check' }); } } }
                        : { action: { label: 'פתח', onClick: () => app.navigate(`course/${courseId}`) } });
                }
                return courseId;
            } catch (e) {
                toast(`ההורדה נכשלה: ${e.message}`, { icon: 'alert', color: 'var(--red)' });
                return null;
            }
        },

        async catalogUpdate(courseId) {
            const index = app.catalog.index || await loadCatalog();
            const u = findUpdates(app.state, index).find(x => x.course.id === courseId);
            if (!u) return;
            try {
                const raw = await fetchCatalogCourse(index, u.entry, app.state.semester.startDate);
                const normalized = normalizeState({ schemaVersion: SCHEMA_VERSION, courses: [raw] }).courses[0];
                actions.updateFromCatalog(courseId, normalized, u.entry.hash);
                toast(`"${u.course.name}" עודכן`, { icon: 'sync', action: { label: 'בטל', onClick: () => app.undo() } });
            } catch (e) {
                toast(`העדכון נכשל: ${e.message}`, { icon: 'alert', color: 'var(--red)' });
            }
        },

        async catalogUpdateAll() {
            for (const u of app.catalogUpdates()) await flows.catalogUpdate(u.course.id);
        },

        // -------------------------------------------------------------- programs
        async openProgram(id) {
            let index = app.catalog.index;
            try { index = index || await loadCatalog(); } catch { /* offline */ }
            const program = programById(index, id);
            if (!program) {
                await alertDialog({ title: 'התוכנית לא נמצאה', message: 'ייתכן שהקישור שגוי, או שאין חיבור לאינטרנט.', buttons: [{ label: 'אישור', value: true, style: 'primary' }] });
                return;
            }
            const inst = institutionOf(index, program.institution);
            const sem = inst?.semesters?.find(s => s.id === program.semester);
            const entries = program.courses.map(cid => courseById(index, cid)).filter(Boolean);
            const have = new Set(app.state.courses.map(c => c.source?.catalogId).filter(Boolean));
            const hasData = app.state.courses.length > 0;
            const todayStr = todayISO(app.now());
            const sheet = openSheet({
                title: program.name,
                done: 'התחלה',
                body: html`<form class="form" data-sheet-form>
                    <div class="hero" style="padding:18px">
                        <div style="font-size:13px" class="muted">${inst?.name || ''}${sem ? ` · ${sem.name}` : ''}</div>
                        <div style="font-size:22px;font-weight:800;margin-top:2px">${program.name}</div>
                        ${program.description ? html`<div class="muted" style="font-size:14px;margin-top:6px">${program.description}</div>` : ''}
                        ${sem ? html`<div class="muted" style="font-size:13px;margin-top:8px">${icon('calendar', 'icon-xs')} ${formatDate(sem.startDate, 'long')} – ${formatDate(sem.endDate, 'long')}</div>` : ''}
                    </div>
                    <div class="section-label" style="padding-inline:4px">הקורסים בתוכנית</div>
                    <div class="list">${entries.map(e => html`<label class="row" style="cursor:pointer">
                        <div class="avatar sm" style="${colorVar(e.color)}">${courseEmoji(e)}</div>
                        <span class="row-main"><span class="row-title strong">${e.name}</span><span class="row-sub">${[e.code, e.group, e.instructor].filter(Boolean).join(' · ')}</span></span>
                        ${have.has(e.id) ? html`<span class="chip green">כבר אצלך</span>` : html`<input type="checkbox" name="courses" value="${e.id}" checked style="width:20px;height:20px;accent-color:var(--accent)">`}
                    </label>`)}</div>
                    ${sem ? html`<label class="hstack" style="gap:10px;font-size:14px"><input type="checkbox" name="setSemester" ${!hasData || app.state.semester.endDate < todayISO(app.now()) ? 'checked' : ''}> להגדיר את תאריכי הסמסטר לפי התוכנית</label>` : ''}
                    ${todayStr > (sem?.startDate || app.state.semester.startDate) ? html`<label class="hstack" style="gap:10px;font-size:14px;align-items:flex-start"><input type="checkbox" name="pastDone" checked style="margin-top:3px"> <span>מצטרפים באמצע הסמסטר? לסמן כבוצע את כל מה שכבר עבר (יחידות, מפגשים ומטלות), כדי שהרשימה תתחיל נקייה</span></label>` : ''}
                    ${hasData ? html`<label class="hstack" style="gap:10px;font-size:14px"><input type="checkbox" name="replace"> להחליף את הקורסים שכבר יש לי (נשמר גיבוי)</label>` : ''}
                    <div class="progress" hidden data-progress><span style="width:0%"></span></div>
                </form>`,
                onDone: async s => {
                    const d = formData(s.body.querySelector('form'));
                    const ids = d.courses || [];
                    if (!ids.length) { toast('לא נבחרו קורסים'); return false; }
                    const bar = s.body.querySelector('[data-progress]');
                    bar.hidden = false;
                    s.el.querySelector('[data-sheet-done]').disabled = true;
                    const userStart = d.setSemester && sem ? sem.startDate : app.state.semester.startDate;
                    const raws = [];
                    try {
                        for (const [i, cid] of ids.entries()) {
                            raws.push(await fetchCatalogCourse(index, courseById(index, cid), userStart));
                            bar.firstElementChild.style.width = `${Math.round(((i + 1) / ids.length) * 100)}%`;
                        }
                    } catch (e) {
                        toast(`ההורדה נכשלה: ${e.message}`, { icon: 'alert', color: 'var(--red)' });
                        s.el.querySelector('[data-sheet-done]').disabled = false;
                        return false;
                    }
                    const added = actions.addCoursesFrom({ schemaVersion: SCHEMA_VERSION, courses: raws }, {
                        replace: !!d.replace,
                        semester: d.setSemester && sem ? { startDate: sem.startDate, endDate: sem.endDate, name: sem.name, institution: program.institution } : null,
                        label: `טעינת "${program.name}"`,
                        pastDone: d.pastDone ? todayStr : null,
                    });
                    if (added) confetti(null, { big: true, emoji: ['🎓', '📚', '✨', ...raws.map(r => courseEmoji(r))] });
                    toast(`נוספו ${added} קורסים. בהצלחה בסמסטר! 🎓`, { duration: 4500, action: { label: 'בטל', onClick: () => app.undo() } });
                    app.navigate('today');
                },
            });
        },

        async shareProgramLink(id) {
            const url = `${appBaseUrl()}?p=${encodeURIComponent(id)}`;
            if ((await shareOrCopy(url, 'סמי')) === 'copied') toast('הקישור לתוכנית הועתק', { icon: 'link' });
        },

        // -------------------------------------------------------------- course menu
        courseMenu(anchor, courseId) {
            const c = app.state.courses.find(x => x.id === courseId);
            if (!c) return;
            const idx = app.state.courses.indexOf(c);
            openMenu(anchor, [
                { label: 'עריכת פרטי הקורס', icon: 'pencil', onSelect: () => courseSheet(app, courseId) },
                { label: c.institution === 'openu' ? 'השלמה מלוח זמנים או חוברת' : 'השלמה מסילבוס או צילום', icon: 'sparkles', onSelect: () => importSheet(app, { tab: 'file', courseId }) },
                { label: 'הוספת משימה לקורס', icon: 'task', onSelect: () => { const s = taskSheet(app); s.body.querySelector('select[name=courseId]').value = courseId; } },
                '-',
                { label: 'שיתוף כקישור (בלי ההתקדמות)', icon: 'share', onSelect: async () => {
                    const url = `${appBaseUrl()}#${encodeTemplateHash(app.state, { name: c.name, courseIds: [courseId] })}`;
                    if ((await shareOrCopy(url, c.name)) === 'copied') toast('הקישור הועתק', { icon: 'link' });
                } },
                { label: 'שיתוף עם הקהילה (מאגר)', icon: 'users', onSelect: () => flows.communityShare(courseId) },
                { label: 'הורדת קובץ הקורס', icon: 'download', onSelect: () => {
                    download(`${c.name}.json`, JSON.stringify(exportCourseFile(c, app.state.progress[c.id] || {}, 'personal'), null, 2));
                } },
                { label: 'עריכה מתקדמת (JSON)', icon: 'code', onSelect: () => flows.editCourseJSON(courseId) },
                ...(c.source ? [{ label: 'בדיקת עדכונים במאגר', icon: 'sync', onSelect: async () => {
                    await app.refreshCatalog();
                    if (app.catalogUpdates().some(u => u.course.id === courseId)) flows.catalogUpdate(courseId);
                    else toast('הקורס מעודכן');
                } }] : []),
                '-',
                ...(idx > 0 ? [{ label: 'הזזה למעלה', icon: 'arrow-up', onSelect: () => actions.moveCourse(courseId, -1) }] : []),
                ...(idx < app.state.courses.length - 1 ? [{ label: 'הזזה למטה', icon: 'arrow-down', onSelect: () => actions.moveCourse(courseId, 1) }] : []),
                { label: 'מחיקת הקורס', icon: 'trash', destructive: true, onSelect: () => flows.deleteCourse(courseId) },
            ]);
        },

        async deleteCourse(courseId) {
            const c = app.state.courses.find(x => x.id === courseId);
            if (!c) return;
            const ok = await confirmDialog({ title: `למחוק את "${c.name}"?`, message: 'כל היחידות, המטלות, המפגשים והסימונים של הקורס יימחקו. אפשר לבטל מיד אחרי.', confirm: 'מחיקה', destructive: true });
            if (!ok) return;
            actions.deleteCourse(courseId);
            app.navigate('courses');
            toast(`"${c.name}" נמחק`, { icon: 'trash', color: 'var(--red)', action: { label: 'בטל', onClick: () => app.undo() } });
        },

        editCourseJSON(courseId) {
            const c = app.state.courses.find(x => x.id === courseId);
            const sheet = openSheet({
                title: `JSON · ${c.name}`,
                size: 'wide',
                done: 'שמירה',
                body: html`<p class="muted" style="font-size:13px;margin-bottom:10px">עריכה ישירה של תוכן הקורס. שדות <code>completed</code> ו-<code>grade</code> נשמרים כהתקדמות שלך.</p>
                    <textarea class="input code" rows="22" spellcheck="false">${JSON.stringify(exportCourseFile(c, app.state.progress[c.id] || {}, 'personal'), null, 2)}</textarea>`,
                onDone: async () => {
                    try {
                        const data = JSON.parse(sheet.body.querySelector('textarea').value);
                        if (!isObj(data) || !data.name) throw new Error('חסר שדה name');
                        actions.replaceCourseContent(courseId, data);
                        toast('הקורס עודכן', { action: { label: 'בטל', onClick: () => app.undo() } });
                    } catch (e) {
                        await alertDialog({ title: 'שגיאה ב-JSON', message: e.message, buttons: [{ label: 'אישור', value: true, style: 'primary' }] });
                        return false;
                    }
                },
            });
        },

        communityShare(courseId) {
            const c = app.state.courses.find(x => x.id === courseId);
            const index = app.catalog.index;
            const insts = index?.institutions || [];
            const sheet = openSheet({
                title: 'שיתוף עם הקהילה',
                done: 'המשך ל-GitHub',
                body: html`<form class="form" data-sheet-form>
                    <p style="font-size:14px">תודה! 💙 הקורס יעלה למאגר הציבורי, וכל סטודנט יוכל להוסיף אותו בלחיצה. <strong>הסימונים, הציונים וההערות שלך לא נשלחים.</strong></p>
                    <div class="form-grid">
                        <div class="field"><label>מוסד</label><select class="input" name="inst">
                            ${insts.map(i => html`<option value="${i.folder}" ${c.institution === i.id ? 'selected' : ''}>${i.name}</option>`)}
                            <option value="">אחר…</option>
                        </select></div>
                        <div class="field"><label>מוסד (אם "אחר")</label><input class="input" name="instOther" placeholder="אוניברסיטת תל אביב"></div>
                        <div class="field span-2"><label>קבוצת לימוד / שם הקובץ</label><input class="input" name="group" required placeholder="לדוגמה: קבוצה 01, שיעור-01 תרגול-03" value="${c.source?.path?.split('/').pop()?.replace(/\.json$/, '') || ''}"></div>
                    </div>
                    <ol class="muted" style="font-size:13px;padding-inline-start:18px;list-style:decimal;line-height:1.7">
                        <li>הקוד יועתק ללוח, ותיפתח ב-GitHub עמוד ליצירת קובץ, עם השם כבר ממולא.</li>
                        <li>מדביקים את הקוד בתיבה הגדולה (Ctrl+V).</li>
                        <li>לוחצים <strong>Commit changes</strong> ואז <strong>Propose changes</strong>. זהו!</li>
                    </ol>
                </form>`,
                onDone: async () => {
                    const d = formData(sheet.body.querySelector('form'));
                    if (!d.group.trim()) return false;
                    const folder = (d.inst || d.instOther || '').trim().replace(/[\\/:*?"<>|]/g, '');
                    if (!folder) return false;
                    const clean = s => String(s).replace(/[\\/:*?"<>|]/g, '').trim();
                    const path = `courses/${folder}/${clean(`${c.code ? c.code + ' - ' : ''}${c.name}`)}/${clean(d.group)}.json`;
                    const data = exportCourseFile(c, {}, 'community');
                    delete data.id;
                    await copyText(JSON.stringify(data, null, 2));
                    window.open(`${REPO_URL}/new/main?filename=${encodeURIComponent(path)}`, '_blank', 'noopener');
                    toast('הקוד הועתק. הדביקו אותו ב-GitHub', { icon: 'copy', duration: 6000 });
                },
            });
        },

        // -------------------------------------------------------------- data management
        snapshots() {
            const list = app.store.listSnapshots();
            const sheet = openSheet({
                title: 'גיבויים אוטומטיים',
                cancel: 'סגירה',
                done: false,
                body: html`<p class="muted" style="font-size:14px;margin-bottom:12px">המערכת שומרת נקודת שחזור פעם ביום, ולפני כל פעולה גדולה (ייבוא, מחיקת קורס, טעינת תוכנית). השחזור עצמו הפיך.</p>
                    <div class="list with-icons">${list.length ? list.map((s, i) => html`<div class="row">
                        <div class="icon-badge" style="--c: var(--purple)">${icon('history')}</div>
                        <div class="row-main"><div class="row-title">${s.label}</div><div class="row-sub">${new Date(s.at).toLocaleString('he-IL', { dateStyle: 'medium', timeStyle: 'short' })} · ${s.courses} קורסים</div></div>
                        <button class="btn btn-tinted btn-sm" data-restore="${i}">שחזור</button>
                    </div>`) : html`<div class="row"><span class="muted">אין עדיין גיבויים</span></div>`}</div>`,
            });
            sheet.body.addEventListener('click', async e => {
                const b = e.target.closest('[data-restore]');
                if (!b) return;
                const ok = await confirmDialog({ title: 'לשחזר את הגיבוי?', message: 'המצב הנוכחי יישמר כגיבוי לפני השחזור.', confirm: 'שחזור' });
                if (!ok) return;
                app.store.restoreSnapshot(+b.dataset.restore);
                sheet.close();
                toast('הגיבוי שוחזר', { icon: 'history', action: { label: 'בטל', onClick: () => app.undo() } });
            });
        },

        editStateJSON() {
            const sheet = openSheet({
                title: 'עריכת כל הנתונים',
                size: 'wide',
                done: 'שמירה',
                body: html`<p class="muted" style="font-size:13px;margin-bottom:10px">כל המצב כ-JSON (מבנה v${SCHEMA_VERSION}, מתועד ב-docs/SCHEMA.md). אפשר גם להדביק גיבוי ישן מגרסה 2.</p>
                    <textarea class="input code" rows="24" spellcheck="false">${JSON.stringify(app.state, null, 2)}</textarea>`,
                onDone: async () => {
                    try {
                        const data = JSON.parse(sheet.body.querySelector('textarea').value);
                        actions.replaceAll(data, 'עריכת JSON');
                        toast('הנתונים נשמרו', { action: { label: 'בטל', onClick: () => app.undo() } });
                    } catch (e) {
                        await alertDialog({ title: 'שגיאה ב-JSON', message: e.message, buttons: [{ label: 'אישור', value: true, style: 'primary' }] });
                        return false;
                    }
                },
            });
        },

        async resetAll() {
            const ok = await confirmDialog({ title: 'למחוק את כל הנתונים?', message: 'כל הקורסים, הסימונים והמשימות יימחקו מהמכשיר הזה. גיבוי אחרון יישמר בגיבויים האוטומטיים.', confirm: 'מחיקת הכול', destructive: true });
            if (!ok) return;
            app.store.clearAll();
            app.navigate('today');
            toast('כל הנתונים נמחקו', { icon: 'trash', color: 'var(--red)', action: { label: 'בטל', onClick: () => app.undo() } });
        },

        addMenu(anchor) {
            openMenu(anchor, [
                { label: 'משימה אישית', icon: 'task', onSelect: () => taskSheet(app) },
                ...(app.state.courses.length ? [
                    { label: 'מטלה', icon: 'assignment', onSelect: () => flows.pickCourseThen('assignments') },
                    { label: 'מפגש', icon: 'meeting', onSelect: () => flows.pickCourseThen('meetings') },
                    { label: 'בחינה', icon: 'exam', onSelect: () => flows.pickCourseThen('exams') },
                ] : []),
                '-',
                { label: 'קורס', icon: 'plus', onSelect: () => importSheet(app) },
            ]);
        },

        addCourseMenu(anchor) {
            openMenu(anchor, [
                { label: 'חיפוש באוניברסיטה', icon: 'search', onSelect: () => importSheet(app) },
                { label: 'מסילבוס או צילום', icon: 'sparkles', onSelect: () => importSheet(app, { tab: 'file' }) },
                { label: 'מהמאגר', icon: 'catalog', onSelect: () => app.navigate('catalog') },
                '-',
                { label: 'קורס חדש', icon: 'pencil', onSelect: () => courseSheet(app) },
                { label: 'ייבוא מקובץ', icon: 'upload', onSelect: () => flows.importFile() },
            ]);
        },

        pickCourseThen(kind) {
            const courses = app.state.courses;
            if (courses.length === 1) { itemSheet(app, courses[0].id, kind); return; }
            const sheet = openSheet({
                title: 'לאיזה קורס?',
                done: false,
                size: 'narrow',
                body: html`<div class="list">${courses.map(c => html`<button class="row tappable" data-pick-course="${c.id}">
                    <span class="dot" style="${colorVar(c.color)}"></span><span class="row-main">${courseEmoji(c)} ${c.name}</span>${icon('chevron-forward', 'chevron')}
                </button>`)}</div>`,
            });
            sheet.body.addEventListener('click', e => {
                const b = e.target.closest('[data-pick-course]');
                if (!b) return;
                sheet.close();
                setTimeout(() => itemSheet(app, b.dataset.pickCourse, kind), 240);
            });
        },
    };
    return flows;
}
