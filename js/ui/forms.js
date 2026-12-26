// Editing sheets: course, items (unit / assignment / meeting / exam / link), personal task.
import { html, setHTML } from './html.js';
import { icon } from './icons.js';
import { openSheet, toast } from './overlay.js';
import { formData } from './events.js';
import { COURSE_COLORS, MEETING_TYPES, LINK_ICONS } from '../core/schema.js';
import { addDays, todayISO, isValidISODate } from '../core/dates.js';
import { toNumber } from '../core/util.js';
import { courseEmoji } from '../core/emoji.js';
import { emojiSheet, emojiButton, emojiLine } from './emoji.js';
import { confetti } from './fun.js';


/** Wire [data-pick] buttons inside a sheet: they set a hidden input and toggle aria-pressed. */
function bindPickers(root) {
    root.addEventListener('click', e => {
        const btn = e.target.closest('[data-pick]');
        if (!btn) return;
        e.preventDefault();
        const name = btn.dataset.pick;
        root.querySelectorAll(`[data-pick="${name}"]`).forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        const input = root.querySelector(`input[name="${name}"]`);
        if (input) input.value = btn.dataset.value;
    });
}

function field(label, control, { hint = '', span = false } = {}) {
    return html`<div class="field ${span ? 'span-2' : ''}"><label>${label}</label>${control}${hint ? html`<div class="field-hint">${hint}</div>` : ''}</div>`;
}

// ------------------------------------------------------------------ course

/** Semi's choice shows once there is a name to choose by. */
const emojiNow = course => (course.name || course.emoji
    ? html`${emojiButton(course, html`data-form-emoji`, { style: '--c: var(--accent)' })}${emojiLine(course, html`data-form-emoji`)}`
    : html`<span class="field-hint">✨ אבחר לפי שם הקורס, ואפשר יהיה להחליף</span>`);

export function courseSheet(app, courseId = null) {
    const c = courseId ? app.state.courses.find(x => x.id === courseId) : null;
    const color = c?.color || COURSE_COLORS[app.state.courses.length % COURSE_COLORS.length];
    const emoji = c?.emoji || '';
    const sheet = openSheet({
        title: c ? 'עריכת קורס' : 'קורס חדש',
        done: c ? 'שמירה' : 'יצירה',
        body: html`<form class="form" data-sheet-form autocomplete="off">
            <div class="form-grid">
                ${field('שם הקורס', html`<input class="input" name="name" required value="${c?.name || ''}" placeholder="לדוגמה: אלגוריתמים" autofocus>`, { span: true })}
                ${field('קוד קורס', html`<input class="input" name="code" value="${c?.code || ''}" placeholder="20417" inputmode="text">`)}
                ${field('מרצה / מנחה', html`<input class="input" name="instructor" value="${c?.instructor || ''}">`)}
                ${field('זמני השיעורים', html`<input class="input" name="time" value="${c?.time || ''}" placeholder="ב׳ 10:00–12:00">`, { span: true })}
            </div>
            <div class="field">
                <label>צבע</label>
                <input type="hidden" name="color" value="${color}">
                <div class="swatches">${COURSE_COLORS.map(col => html`<button type="button" class="swatch" style="--c: ${col}" data-pick="color" data-value="${col}" aria-pressed="${col === color ? 'true' : 'false'}" aria-label="${col}"></button>`)}</div>
            </div>
            <div class="field">
                <label>אימוג׳י</label>
                <input type="hidden" name="emoji" value="${emoji}">
                <div class="hstack gap-12 emoji-current">${emojiNow({ name: c?.name || '', units: c?.units, emoji })}</div>
            </div>
            <div class="form-grid three">
                ${field('נקודות זכות (נ״ז)', html`<input class="input" type="number" name="credits" min="0" step="0.5" value="${c?.credits ?? ''}">`)}
                ${field('נקודות מטלה נדרשות', html`<input class="input" type="number" name="minRequiredPoints" min="0" value="${c?.minRequiredPoints ?? ''}" placeholder="לא חובה">`, { hint: 'למשל ממ״נים בפתוחה' })}
                ${field('משקל הבחינה (%)', html`<input class="input" type="number" name="examWeight" min="0" max="100" value="${c?.grading?.examWeight ?? ''}" placeholder="לא חובה">`)}
            </div>
            <details>
                <summary class="muted" style="cursor:pointer;font-size:14px">מתקדם</summary>
                <div class="form-grid mt-12">
                    ${field('תחילת שבוע 1 לקורס הזה', html`<input class="input" type="date" name="semesterStart" value="${c?.semesterStart || ''}">`, { hint: 'רק אם הקורס שייך ללוח שנה אחר מהסמסטר הכללי', span: true })}
                </div>
            </details>
        </form>`,
        onDone: () => {
            const form = sheet.body.querySelector('form');
            if (!form.reportValidity()) return false;
            const d = formData(form);
            const fields = {
                name: d.name.trim(), code: d.code.trim(), instructor: d.instructor.trim(), time: d.time.trim(),
                color: d.color, emoji: d.emoji,
                credits: toNumber(d.credits, null), minRequiredPoints: toNumber(d.minRequiredPoints, null),
                grading: { examWeight: toNumber(d.examWeight, null) },
                semesterStart: isValidISODate(d.semesterStart) ? d.semesterStart : '',
            };
            if (c) {
                app.actions.updateCourse(c.id, fields);
                toast('הקורס עודכן');
            } else {
                const id = app.actions.addCourse(fields);
                confetti(null, { count: 30, emoji: [courseEmoji(fields), '✨'] });
                toast('הקורס נוצר. עכשיו מוסיפים יחידות, מטלות ומפגשים', { duration: 4000 });
                app.navigate(`course/${id}/units`);
            }
        },
    });
    bindPickers(sheet.body);
    // The automatic emoji follows the name as it is typed.
    const form = sheet.body.querySelector('form');
    const now = () => ({ name: form.elements.name.value.trim(), units: c?.units, emoji: form.elements.emoji.value });
    const show = () => setHTML(sheet.body.querySelector('.emoji-current'), emojiNow(now()));
    form.elements.name.addEventListener('input', show);
    sheet.body.addEventListener('click', e => {
        if (e.target.closest('[data-form-emoji]')) emojiSheet({ ...now(), name: now().name || 'הקורס החדש' }, picked => { form.elements.emoji.value = picked; show(); });
    });
    return sheet;
}

// ------------------------------------------------------------------ items

const ITEM_TITLES = { units: 'יחידת לימוד', assignments: 'מטלה', meetings: 'מפגש', exams: 'בחינה', links: 'קישור' };

function itemFields(kind, it, ctx) {
    switch (kind) {
        case 'units':
            return html`<div class="form-grid three">
                ${field('משבוע', html`<input class="input" type="number" name="startWeek" min="1" max="60" required value="${it.startWeek ?? ctx.week}">`)}
                ${field('עד שבוע', html`<input class="input" type="number" name="endWeek" min="1" max="60" required value="${it.endWeek ?? ctx.week}">`)}
                ${field('הערכת שעות', html`<input class="input" type="number" name="hours" min="0" step="0.5" value="${it.hours ?? ''}" placeholder="לא חובה">`)}
            </div>`;
        case 'assignments':
            return html`<div class="form-grid three">
                ${field('תאריך הגשה', html`<input class="input" type="date" name="date" required value="${it.date || ctx.today}">`)}
                ${field('שעה', html`<input class="input" type="time" name="time" value="${it.time || ''}">`)}
                ${field('נקודות / משקל', html`<input class="input" type="number" name="points" min="0" step="any" value="${it.points ?? ''}" placeholder="0">`)}
            </div>
            <label class="hstack" style="gap:10px"><input type="checkbox" name="mandatory" ${it.mandatory ? 'checked' : ''}> מטלת חובה</label>`;
        case 'meetings':
            return html`<div class="form-grid">
                ${field('סוג', html`<select class="input" name="type">${Object.entries(MEETING_TYPES).map(([k, v]) => html`<option value="${k}" ${(it.type || 'meeting') === k ? 'selected' : ''}>${v}</option>`)}</select>`)}
                ${field('תאריך', html`<input class="input" type="date" name="date" required value="${it.date || ctx.today}">`)}
                ${field('שעת התחלה', html`<input class="input" type="time" name="time" value="${it.time || ''}">`)}
                ${field('שעת סיום', html`<input class="input" type="time" name="endTime" value="${it.endTime || ''}">`)}
                ${field('מיקום', html`<input class="input" name="location" value="${it.location || ''}" placeholder="בניין, חדר או זום">`)}
                ${field('קישור (זום / הקלטה)', html`<input class="input ltr" type="url" name="url" value="${it.url || ''}" placeholder="https://">`)}
            </div>
            ${!it.id ? field('חזרה שבועית', html`<select class="input" name="repeat">
                <option value="1">ללא חזרה</option>
                ${[4, 6, 8, 10, 12, 13, 14].map(n => html`<option value="${n}">${n} שבועות</option>`)}
            </select>`, { hint: 'ייווצרו מפגשים באותו יום ושעה בכל שבוע' }) : ''}`;
        case 'exams':
            return html`<div class="form-grid">
                ${field('מועד', html`<select class="input" name="moed">${['', 'א', 'ב', 'ג', 'מיוחד'].map(m => html`<option value="${m}" ${(it.moed || '') === m ? 'selected' : ''}>${m ? `מועד ${m}` : '—'}</option>`)}</select>`)}
                ${field('תאריך', html`<input class="input" type="date" name="date" required value="${it.date || ''}">`)}
                ${field('שעת התחלה', html`<input class="input" type="time" name="time" value="${it.time || ''}">`)}
                ${field('שעת סיום', html`<input class="input" type="time" name="endTime" value="${it.endTime || ''}">`)}
                ${field('מיקום', html`<input class="input" name="location" value="${it.location || ''}">`, { span: true })}
            </div>`;
        case 'links':
            return html`<div class="form-grid">
                ${field('כתובת', html`<input class="input ltr" type="url" name="url" required value="${it.url || ''}" placeholder="https://">`, { span: true })}
                ${field('סוג', html`<select class="input" name="icon">${Object.entries(LINK_ICONS).map(([k, v]) => html`<option value="${k}" ${(it.icon || 'globe') === k ? 'selected' : ''}>${v}</option>`)}</select>`)}
            </div>`;
        default:
            return '';
    }
}

export function itemSheet(app, courseId, kind, itemId = null) {
    const course = app.state.courses.find(c => c.id === courseId);
    if (!course) return null;
    const it = itemId ? course[kind].find(i => i.id === itemId) || {} : {};
    const today = todayISO(app.now());
    const ctx = { today, week: Math.max(1, Math.floor((new Date(today) - new Date(course.semesterStart || app.state.semester.startDate)) / 6048e5) + 1) };
    const defaultTitle = kind === 'exams' ? 'בחינה' : '';
    const sheet = openSheet({
        title: `${itemId ? 'עריכת' : 'הוספת'} ${ITEM_TITLES[kind]}`,
        done: itemId ? 'שמירה' : 'הוספה',
        body: html`<form class="form" data-sheet-form autocomplete="off">
            <div class="hstack muted" style="font-size:13px"><span class="dot" style="--c: ${course.color}"></span>${course.name}</div>
            ${field(kind === 'links' ? 'כותרת' : 'שם', html`<input class="input" name="title" required value="${it.title || defaultTitle}" autofocus placeholder="${{ units: 'יחידה 3: עצי חיפוש', assignments: 'ממ״ן 12', meetings: 'הרצאה 5', exams: 'בחינת גמר', links: 'אתר הקורס' }[kind]}">`)}
            ${itemFields(kind, it, ctx)}
        </form>`,
        onDone: () => {
            const form = sheet.body.querySelector('form');
            if (!form.reportValidity()) return false;
            const d = formData(form);
            const item = { ...d };
            delete item.repeat;
            if (kind === 'units' && toNumber(d.endWeek, 1) < toNumber(d.startWeek, 1)) item.endWeek = d.startWeek;
            if (kind === 'meetings' && !itemId && Number(d.repeat) > 1) {
                const items = Array.from({ length: Number(d.repeat) }, (_, i) => ({ ...item, title: `${item.title} ${i + 1}`.trim(), date: addDays(item.date, i * 7) }));
                app.actions.addItems(courseId, kind, items);
                toast(`נוספו ${items.length} מפגשים`);
                return;
            }
            if (itemId) item.id = itemId;
            app.actions.saveItem(courseId, kind, item);
            toast(itemId ? 'נשמר' : `${ITEM_TITLES[kind]} נוספה`.replace('מפגש נוספה', 'מפגש נוסף').replace('קישור נוספה', 'קישור נוסף'));
        },
    });
    return sheet;
}

// ------------------------------------------------------------------ task

export function taskSheet(app, taskId = null) {
    const t = taskId ? app.state.tasks.find(x => x.id === taskId) : null;
    const sheet = openSheet({
        title: t ? 'עריכת משימה' : 'משימה חדשה',
        done: t ? 'שמירה' : 'הוספה',
        body: html`<form class="form" data-sheet-form autocomplete="off">
            ${field('מה צריך לעשות?', html`<input class="input" name="title" required autofocus value="${t?.title || ''}" placeholder="לדוגמה: לקבוע מפגש עם קבוצת הלימוד">`)}
            <div class="form-grid">
                ${field('תאריך יעד', html`<input class="input" type="date" name="date" value="${t ? t.date : todayISO(app.now())}">`)}
                ${field('קורס', html`<select class="input" name="courseId"><option value="">כללי</option>${app.state.courses.map(c => html`<option value="${c.id}" ${t?.courseId === c.id ? 'selected' : ''}>${courseEmoji(c)} ${c.name}</option>`)}</select>`)}
            </div>
        </form>`,
        onDone: () => {
            const form = sheet.body.querySelector('form');
            if (!form.reportValidity()) return false;
            const d = formData(form);
            if (t) app.actions.updateTask(t.id, { title: d.title.trim(), date: d.date, courseId: d.courseId });
            else app.actions.addTask({ title: d.title.trim(), date: d.date, courseId: d.courseId });
            toast(t ? 'המשימה עודכנה' : 'המשימה נוספה');
        },
    });
    return sheet;
}

export { icon };
