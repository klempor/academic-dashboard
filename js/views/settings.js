// "הגדרות" — semester, appearance, AI agents, calendar, sync, backup.
import { html } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { navbar, pageHead, segmented } from '../ui/components.js';
import { ACCENTS } from '../core/schema.js';
import { myInstitution, semesterRows, OTHER } from '../ui/institution.js';
import { APP_VERSION } from '../config.js';

function navRow({ iconName, color, title, sub = '', action = '', href = '', trailing = '', data = {} }) {
    const inner = html`
        <div class="icon-badge" style="--c: ${color}">${icon(iconName)}</div>
        <div class="row-main"><div class="row-title">${title}</div>${sub ? html`<div class="row-sub">${sub}</div>` : ''}</div>
        <div class="row-trailing">${trailing}${href || action ? icon('chevron-forward', 'chevron') : ''}</div>`;
    if (href) return html`<a class="row tappable" href="${href}" target="_blank" rel="noopener">${inner}</a>`;
    return html`<div class="row ${action ? 'tappable' : ''}" ${action ? html`data-action="${action}" role="button" tabindex="0"` : ''} ${Object.entries(data).map(([k, v]) => html` data-${k}="${v}"`)}>${inner}</div>`;
}

export function render(app) {
    const s = app.state;
    const index = app.catalog.index;
    const inst = myInstitution(app);
    const snapshots = app.store.listSnapshots();
    const server = app.sync.status();

    return html`
        ${navbar({ title: 'הגדרות' })}
        ${pageHead({ title: 'הגדרות' })}

        <div class="split">
        <div>
        <section class="section">
            <div class="section-label">🏫 הלימודים שלי</div>
            <div class="list">
                <div class="row tappable" data-action="institution-open" role="button" tabindex="0">
                    <div class="row-main"><div class="row-sub">המוסד שלי</div><div class="row-title strong">${inst?.name || (s.semester.institution === OTHER ? 'מוסד אחר' : 'עוד לא נבחר')}</div></div>
                    <div class="row-trailing"><span class="link-btn">${s.semester.institution ? 'החלפה' : 'בחירה'}</span></div>
                </div>
                ${inst ? semesterRows(app, inst) : ''}
            </div>
            <details class="sem-custom" ${s.semester.custom || !inst ? 'open' : ''}>
                <summary>${inst ? 'התאריכים שלי שונים' : 'תאריכי הסמסטר'}</summary>
                <form class="list" data-submit="semester-save" style="padding-bottom:4px">
                    <div class="row" style="flex-wrap:wrap;gap:12px">
                        <div class="field" style="flex:1;min-width:130px"><label for="sem-start">תחילת הסמסטר (שבוע 1)</label><input id="sem-start" class="input" type="date" name="startDate" value="${s.semester.startDate}" required data-change="semester-field"></div>
                        <div class="field" style="flex:1;min-width:130px"><label for="sem-end">סוף הסמסטר</label><input id="sem-end" class="input" type="date" name="endDate" value="${s.semester.endDate}" required data-change="semester-field"></div>
                    </div>
                    <div class="row">
                        <div class="field" style="flex:1"><label for="sem-name">שם (לא חובה)</label><input id="sem-name" class="input" name="name" value="${s.semester.name}" placeholder="לדוגמה: סמסטר א׳ תשפ״ז" data-change="semester-field"></div>
                    </div>
                </form>
            </details>
            <div class="section-foot">${inst && !s.semester.custom ? 'התאריכים מהלוח הרשמי של המוסד. ' : ''}${inst && s.semester.custom ? 'קבעתם תאריכים משלכם. בחירה בסמסטר למעלה מחזירה לתאריכים הרשמיים. ' : ''}לפי התאריכים מחושבים שבועות הלימוד. קורס ממוסד אחר שומר על התאריכים שלו.</div>
        </section>

        <section class="section">
            <div class="section-label">🎨 מראה</div>
            <div class="list">
                <div class="row" style="justify-content:space-between;flex-wrap:wrap">
                    <span>ערכת צבעים</span>
                    ${segmented([{ value: 'system', label: 'אוטומטי' }, { value: 'light', label: 'בהיר' }, { value: 'dark', label: 'כהה' }], s.settings.appearance, 'set-appearance')}
                </div>
                <div class="row" style="justify-content:space-between;gap:12px">
                    <div class="row-main"><div class="row-title">חגיגות ואנימציות 🎉</div><div class="row-sub">קונפטי ומילים טובות כשמסיימים משימות</div></div>
                    <button class="toggle" role="switch" aria-checked="${s.settings.celebrations !== false ? 'true' : 'false'}" aria-label="חגיגות ואנימציות" data-action="toggle-celebrations"></button>
                </div>
                <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:12px">
                    <span>צבע הדגשה</span>
                    <div class="swatches" role="group" aria-label="צבע הדגשה">
                        ${Object.entries(ACCENTS).map(([id, a]) => html`<button class="swatch" style="--c: ${a.light}" aria-pressed="${s.settings.accent === id ? 'true' : 'false'}" aria-label="${a.name}" title="${a.name}" data-action="set-accent" data-value="${id}"></button>`)}
                    </div>
                </div>
            </div>
        </section>

        <section class="section">
            <div class="section-label">🤖 סוכני AI</div>
            <div class="list with-icons">
                ${navRow({ iconName: 'sparkles', color: 'var(--indigo)', title: 'העתקת תמונת מצב לסוכן', sub: 'Markdown והנחיה מוכנה ל-ChatGPT, Claude או Gemini', action: 'ai-copy' })}
                ${navRow({ iconName: 'code', color: 'var(--gray)', title: 'הורדת התוכנית השבועית כ-JSON', sub: 'פורמט מובנה לסוכנים ולאוטומציות', action: 'ai-json' })}
                ${navRow({ iconName: 'bolt', color: 'var(--orange)', title: 'חיבור ישיר ל-Claude ולסוכנים (MCP ו-API)', sub: server.configured ? 'הסוכן רואה את השבוע שלך בעצמו, בלי להעתיק ולהדביק' : 'יגיע עם חשבון הסנכרון', action: server.configured ? 'agent-token' : '', trailing: server.configured ? html`<span class="chip purple">חדש ✨</span>` : html`<span class="chip gray">בקרוב</span>` })}
            </div>
            <div class="section-foot">גם סוכני דפדפן יכולים לקרוא את המצב ישירות מהדף: <code class="ltr">#dashboard-state</code> או <code class="ltr">window.academicDashboard</code>.</div>
        </section>
        </div>

        <div>
        <section class="section">
            <div class="section-label">📆 יומן</div>
            <div class="list with-icons">
                ${server.configured ? navRow({ iconName: 'sync', color: 'var(--green)', title: 'יומן שמתעדכן לבד', sub: 'מנוי מ-Google Calendar או מהיומן של אפל: כל שינוי בסמי מופיע שם', action: 'calendar-feed', trailing: html`<span class="chip purple">חדש ✨</span>` }) : ''}
                ${navRow({ iconName: 'calendar-plus', color: 'var(--red)', title: 'ייצוא ליומן (‎.ics)', sub: 'קובץ חד-פעמי: מפגשים, הגשות ובחינות', action: 'export-ics' })}
            </div>
        </section>

        <section class="section">
            <div class="section-label">🔄 סנכרון בין מכשירים</div>
            <div class="list with-icons">
                ${navRow({ iconName: 'cloud', color: 'var(--blue)', title: server.signedIn ? `מחובר כ-${server.user}` : 'סנכרון אוטומטי עם חשבון Google', sub: server.configured ? (server.signedIn ? (server.error ? `⚠️ ${server.error}` : server.busy ? 'מסנכרן…' : `סונכרן לאחרונה ${server.lastSync || '—'}`) : 'מתחברים פעם אחת, והנתונים מתעדכנים בכל המכשירים') : 'כל הטלפונים והמחשבים שלך מעודכנים תמיד', action: server.configured ? 'sync-account' : '', trailing: server.configured ? (server.signedIn ? html`<span class="chip green">☁️ פעיל</span>` : '') : html`<span class="chip gray">בקרוב</span>` })}
                ${navRow({ iconName: 'link', color: 'var(--green)', title: 'קישור סנכרון חד-פעמי', sub: 'פותחים במכשיר השני ובוחרים מיזוג או החלפה', action: 'sync-link' })}
                ${navRow({ iconName: 'share', color: 'var(--teal)', title: 'שיתוף הסמסטר כתבנית', sub: 'הקורסים בלי ההתקדמות שלך, לחברים מהמחזור', action: 'share-template' })}
            </div>
        </section>

        <section class="section">
            <div class="section-label">💾 גיבוי ושחזור</div>
            <div class="list with-icons">
                ${navRow({ iconName: 'download', color: 'var(--blue)', title: 'הורדת קובץ גיבוי', action: 'export-backup' })}
                ${navRow({ iconName: 'upload', color: 'var(--green)', title: 'ייבוא מקובץ', sub: 'גיבוי מלא או קובץ של קורס', action: 'import-file' })}
                ${navRow({ iconName: 'history', color: 'var(--purple)', title: 'גיבויים אוטומטיים', sub: snapshots.length ? `${snapshots.length} נקודות שחזור, האחרונה ${new Date(snapshots[0].at).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })}` : 'נוצרים אוטומטית לפני כל פעולה גדולה', action: 'snapshots' })}
                ${navRow({ iconName: 'code', color: 'var(--gray)', title: 'עריכת הנתונים כ-JSON', sub: 'למשתמשים מתקדמים', action: 'edit-json' })}
                ${navRow({ iconName: 'trash', color: 'var(--red)', title: html`<span class="danger">מחיקת כל הנתונים</span>`, action: 'reset-all' })}
            </div>
        </section>

        <section class="section">
            <div class="section-label">💙 אודות</div>
            <div class="list with-icons">
                ${navRow({ iconName: 'book', color: 'var(--orange)', title: 'מדריך למשתמש', href: 'https://github.com/klempor/academic-dashboard/blob/main/USER_GUIDE.md' })}
                ${navRow({ iconName: 'code', color: 'var(--gray)', title: 'קוד המקור ב-GitHub', href: 'https://github.com/klempor/academic-dashboard' })}
                ${navRow({ iconName: 'info', color: 'var(--blue)', title: 'גרסה', trailing: html`<span class="tabular">${APP_VERSION}</span>` })}
            </div>
            <div class="section-foot">סמי · קוד פתוח (MIT) · נבנה באהבה עבור סטודנטים ❤️</div>
        </section>
        </div>
        </div>
    `;
}
