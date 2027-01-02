// The student's institution: one choice that sets the semester dates, the course search and the catalog.

import { html, setHTML } from './html.js';
import { icon } from './icons.js';
import { openSheet, toast } from './overlay.js';
import { formData } from './events.js';
import { ui, persistUI } from './uistate.js';
import { institutionOf } from '../services/catalog.js';
import { formatDateRange, isValidISODate, todayISO } from '../core/dates.js';
import { currentSemesterOf, matchingSemester, officialDates } from '../core/semester.js';

/** For students of an institution that isn't on the list. */
export const OTHER = 'other';

export const myInstitution = app => institutionOf(app.catalog.index, app.state.semester.institution);
export const mySemester = app => (app.state.semester.custom ? null : matchingSemester(myInstitution(app), app.state.semester));

/** Everything follows from here: dates now, and the default of every search later. */
export function setInstitution(app, id, semesterId = '') {
    const index = app.catalog.index;
    const inst = institutionOf(index, id);
    const sem = inst?.semesters.find(s => s.id === semesterId) || currentSemesterOf(inst, todayISO(app.now()));
    if (!sem) return null;
    ui.catalogInstitution = index.courses.some(c => c.institution === id) ? id : '';
    persistUI();
    app.actions.setSemester(officialDates(inst, sem));
    return { inst, sem };
}

/** Semester A / B of the chosen institution, with their dates. */
export const semesterRows = (app, inst) => {
    const on = mySemester(app);
    return inst.semesters.map(s => html`<button type="button" class="row tappable sem-row" data-action="semester-pick" data-id="${s.id}" aria-pressed="${on?.id === s.id ? 'true' : 'false'}">
        <span class="row-main"><span class="row-title strong">${s.name}</span><span class="row-sub">${formatDateRange(s.startDate, s.endDate)}</span></span>
        ${icon('check', 'icon-sm sem-check', 2.6)}</button>`);
};

const customForm = s => html`<form class="form" data-inst-form>
    <p class="muted" style="margin:0">כותבים מתי הסמסטר מתחיל ומסתיים, וסמי מחשב את השבועות.</p>
    <div class="form-grid keep">
        <div class="field"><label for="inst-start">תחילת הסמסטר</label><input id="inst-start" class="input" type="date" name="startDate" required value="${s.startDate}"></div>
        <div class="field"><label for="inst-end">סוף הסמסטר</label><input id="inst-end" class="input" type="date" name="endDate" required value="${s.endDate}"></div>
    </div>
    <button class="btn btn-filled btn-block">שמירה</button>
</form>`;

export function institutionSheet(app) {
    const index = app.catalog.index;
    if (!index) { toast('רשימת המוסדות עוד נטענת. נסו שוב בעוד רגע', { icon: 'sync' }); return null; }
    const today = todayISO(app.now());
    const chosen = app.state.semester.institution;
    const sheet = openSheet({
        title: 'איפה לומדים?', done: false, cancel: 'סגירה',
        body: html`<p class="muted" style="margin:0 0 14px">סמי יכוון לפי זה את תאריכי הסמסטר ואת חיפוש הקורסים.</p>
            <div class="list">${index.institutions.map(i => html`<button type="button" class="row tappable sem-row" data-inst="${i.id}" aria-pressed="${chosen === i.id ? 'true' : 'false'}">
                <span class="row-main"><span class="row-title strong">${i.name}</span><span class="row-sub">${(s => (s ? `${s.name} · ${formatDateRange(s.startDate, s.endDate)}` : ''))(currentSemesterOf(i, today))}</span></span>
                ${icon('check', 'icon-sm sem-check', 2.6)}</button>`)}
                <button type="button" class="row tappable sem-row" data-inst="${OTHER}" aria-pressed="${chosen === OTHER ? 'true' : 'false'}">
                    <span class="row-main"><span class="row-title strong">מוסד אחר</span><span class="row-sub">קובעים את התאריכים לבד</span></span>${icon('check', 'icon-sm sem-check', 2.6)}</button>
            </div>`,
    });
    sheet.body.addEventListener('click', e => {
        const el = e.target.closest('[data-inst]');
        if (!el) return;
        if (el.dataset.inst === OTHER) { sheet.setTitle('מתי הסמסטר שלכם?'); setHTML(sheet.body, customForm(app.state.semester)); return; }
        const r = setInstitution(app, el.dataset.inst);
        sheet.close();
        if (r) toast(`${r.inst.name}, ${r.sem.name}: ${formatDateRange(r.sem.startDate, r.sem.endDate)}`, { icon: 'check', duration: 5000 });
    });
    sheet.body.addEventListener('submit', e => {
        if (!e.target.matches('[data-inst-form]')) return;
        e.preventDefault();
        const d = formData(e.target);
        if (!isValidISODate(d.startDate) || !isValidISODate(d.endDate) || d.endDate <= d.startDate) { toast('סוף הסמסטר צריך להיות אחרי ההתחלה', { icon: 'alert' }); return; }
        ui.catalogInstitution = '';
        persistUI();
        app.actions.setSemester({ startDate: d.startDate, endDate: d.endDate, name: '', institution: OTHER, custom: true });
        sheet.close();
        toast('הסמסטר עודכן', { icon: 'check' });
    });
    return sheet;
}
