// Account sync (Sign in with Google), AI-agent tokens (MCP / API) and the live
// calendar feed. All three need the server (js/services/sync.js, docs/API.md).

import { html } from './html.js';
import { icon, appMark } from './icons.js';
import { openSheet, toast, confirmDialog } from './overlay.js';
import { confetti } from './fun.js';
import { GOOGLE_CLIENT_ID } from '../config.js';
import { apiBase, loadGoogle } from '../services/sync.js';
import { copyText } from '../flows.js';

const when = iso => (iso ? new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '');

function copyField(value, label) {
    return html`<div class="copy-field">
        ${label ? html`<div class="copy-label">${label}</div>` : ''}
        <div class="copy-row"><code class="ltr">${value}</code><button type="button" class="btn btn-tinted btn-sm" data-copy="${value}">${icon('copy', 'icon-xs')}העתקה</button></div>
    </div>`;
}

function wireCopy(root) {
    root.addEventListener('click', async e => {
        const b = e.target.closest('[data-copy]');
        if (!b) return;
        const ok = await copyText(b.dataset.copy);
        toast(ok ? 'הועתק' : 'ההעתקה נכשלה', { icon: ok ? 'check' : 'alert' });
    });
}

// ------------------------------------------------------------------ account

export function accountSheet(app) {
    return app.sync.status().signedIn ? accountDetails(app) : signInSheet(app);
}

export function signInSheet(app, { then } = {}) {
    const sheet = openSheet({
        title: 'סנכרון עם חשבון',
        done: false,
        cancel: 'סגירה',
        body: html`<div class="account-hero">
            ${appMark('account-semi')}
            <h3>כל המכשירים, תמיד מעודכנים ☁️</h3>
            <p class="muted">מתחברים פעם אחת עם Google בכל מכשיר, וסמי דואג שהטלפון והמחשב יראו בדיוק אותו הדבר. גם בלי אינטרנט הכול ממשיך לעבוד, ומסתנכרן כשחוזרים.</p>
        </div>
        <div class="gsi-slot" id="gsi-slot"><span class="muted">טוען את Google…</span></div>
        <p class="fine">🔒 בשרת נשמרים רק השם והמייל מחשבון Google ונתוני הסמסטר. אפשר למחוק הכול בכל רגע מההגדרות.</p>`,
    });
    const slot = sheet.body.querySelector('#gsi-slot');
    const showError = msg => { slot.innerHTML = ''; const p = document.createElement('p'); p.className = 'danger'; p.textContent = msg; slot.appendChild(p); };

    loadGoogle().then(google => {
        if (!slot.isConnected) return;
        google.accounts.id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            ux_mode: 'popup',
            auto_select: false,
            itp_support: true,
            callback: async ({ credential }) => {
                slot.innerHTML = '<span class="muted">מתחברים ומסנכרנים…</span>';
                try {
                    await app.sync.signInWithGoogleCredential(credential);
                    sheet.close();
                    confetti(null, { count: 40, emoji: ['☁️', '✨', '🎉'] });
                    toast(`מחובר! מעכשיו הכול מסונכרן ☁️`, { icon: 'cloud', duration: 4000 });
                    then?.();
                } catch (e) {
                    showError(e.message);
                }
            },
        });
        slot.innerHTML = '';
        const dark = document.documentElement.dataset.theme === 'dark';
        google.accounts.id.renderButton(slot, {
            type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large', shape: 'pill',
            text: 'continue_with', locale: 'he', logo_alignment: 'center', width: Math.min(320, slot.clientWidth || 320),
        });
    }).catch(e => showError(e.message));
    return sheet;
}

function accountDetails(app) {
    const render = () => {
        const s = app.sync.status();
        return html`<div class="account-hero compact">
            ${appMark('account-semi')}
            <h3>${s.name || 'מחובר'}</h3>
            <p class="muted ltr">${s.user}</p>
        </div>
        <div class="list">
            <div class="row"><div class="row-main"><div class="row-title">${s.busy ? 'מסנכרן…' : s.error ? 'הסנכרון נכשל' : 'מסונכרן ✓'}</div>
                <div class="row-sub">${s.error || (s.lastSync ? `לאחרונה ב-${s.lastSync}` : '')}</div></div>
                <div class="row-trailing"><button type="button" class="btn btn-tinted btn-sm" data-acc="sync">${icon('sync', 'icon-xs')}סנכרון עכשיו</button></div></div>
        </div>
        <div class="stack-buttons">
            <button type="button" class="btn btn-gray btn-block" data-acc="agents">🤖 גישה לסוכני AI</button>
            <button type="button" class="btn btn-gray btn-block" data-acc="logout">התנתקות מהמכשיר הזה</button>
            <button type="button" class="btn btn-danger btn-block" data-acc="delete">מחיקת החשבון והנתונים מהשרת</button>
        </div>
        <p class="fine">הנתונים נשארים גם במכשיר. התנתקות רק עוצרת את הסנכרון כאן.</p>`;
    };
    const sheet = openSheet({ title: 'החשבון שלי', done: 'סיום', cancel: false, body: render() });
    sheet.body.addEventListener('click', async e => {
        const b = e.target.closest('[data-acc]');
        if (!b) return;
        const what = b.dataset.acc;
        if (what === 'sync') {
            await app.sync.syncNow();
            sheet.setBody(render());
            const s = app.sync.status();
            toast(s.error ? s.error : 'מסונכרן ✓', { icon: s.error ? 'alert' : 'cloud' });
        } else if (what === 'agents') {
            sheet.close();
            agentSheet(app);
        } else if (what === 'logout') {
            await app.sync.signOut();
            sheet.close();
            toast('התנתקת. הנתונים נשארו במכשיר', { icon: 'cloud' });
        } else if (what === 'delete') {
            const ok = await confirmDialog({
                title: 'למחוק את החשבון מהשרת?',
                message: 'הנתונים והטוקנים של הסוכנים יימחקו מהשרת לצמיתות. במכשיר הזה הכול נשאר.',
                confirm: 'מחיקה', destructive: true,
            });
            if (!ok) return;
            try {
                await app.sync.deleteAccount();
                sheet.close();
                toast('החשבון נמחק מהשרת', { icon: 'trash' });
            } catch (err) {
                toast(err.message, { icon: 'alert' });
            }
        }
    });
}

async function needSignIn(app, then) {
    if (app.sync.status().signedIn) return false;
    const ok = await confirmDialog({
        title: 'קודם מתחברים',
        message: 'הגישה עוברת דרך השרת של סמי, אז צריך להתחבר פעם אחת עם Google (זה גם מפעיל סנכרון בין המכשירים).',
        confirm: 'התחברות',
    });
    if (ok) signInSheet(app, { then });
    return true;
}

// ------------------------------------------------------------------ agents

export async function agentSheet(app) {
    if (await needSignIn(app, () => agentSheet(app))) return;
    const base = apiBase();
    let tokens = [];
    let created = null;
    let loadError = '';

    const reveal = t => html`<div class="token-reveal">
        <div class="token-reveal-title">✅ הטוקן "${t.name}" מוכן. העתיקו עכשיו: הוא לא יוצג שוב</div>
        ${copyField(`${base}/mcp/${t.token}`, html`<strong>Claude</strong> (באתר או באפליקציה): הגדרות ← Connectors ← Add custom connector, ומדביקים את הכתובת`)}
        ${copyField(`claude mcp add --transport http semi ${base}/mcp --header "Authorization: Bearer ${t.token}"`, html`<strong>Claude Code</strong> (טרמינל)`)}
        ${copyField(`curl -H "Authorization: Bearer ${t.token}" ${base}/v1/agent/brief`, html`<strong>API</strong> לכל סוכן אחר (ChatGPT, n8n, סקריפטים)`)}
        ${copyField(t.token, 'הטוקן לבד')}
        <div class="fine" style="text-align:start;margin:0">💡 סוכן שבונה את החיבור בעצמו (כמו MUSE) ומקבל <span class="ltr">403 · error code: 1010</span>? בקשו ממנו להוסיף כותרת <code class="ltr">User-Agent: semi-client/1.0</code>.</div>
    </div>`;

    const render = () => html`
        <p class="muted" style="font-size:14px">חברו את סמי ל-Claude או לכל סוכן אחר, והוא יוכל לראות מה מחכה לכם השבוע, לבנות לכם לוח לימוד, ואם תרשו, גם לסמן וי ולהוסיף משימות. כל סוכן מקבל טוקן משלו, ואפשר לבטל אותו בכל רגע.</p>
        ${created ? reveal(created) : ''}
        <form class="form agent-form" id="agent-form">
            <div class="field"><label>שם הסוכן</label><input class="input" name="name" maxlength="60" placeholder="לדוגמה: Claude"></div>
            <div class="field"><label>הרשאה</label><select class="input" name="scope">
                <option value="read">👀 קריאה בלבד (מומלץ)</option>
                <option value="write">✍️ קריאה וכתיבה: סימון וי והוספת משימות</option>
            </select></div>
            <button type="submit" class="btn btn-filled">${icon('plus', 'icon-sm')}יצירת טוקן</button>
        </form>
        <div class="section-label" style="margin-top:18px">טוקנים פעילים</div>
        <div class="list">${loadError ? html`<div class="row"><span class="danger">${loadError}</span></div>`
            : tokens.length ? tokens.map(t => html`<div class="row">
                <div class="row-main"><div class="row-title">${t.name} <span class="chip ${t.scope === 'write' ? 'orange' : 'green'}">${t.scope === 'write' ? 'קריאה וכתיבה' : 'קריאה'}</span></div>
                <div class="row-sub">נוצר ${when(t.createdAt)}${t.lastUsedAt ? ` · שימוש אחרון ${when(t.lastUsedAt)}` : ' · עוד לא בשימוש'}</div></div>
                <div class="row-trailing"><button type="button" class="btn btn-danger btn-sm" data-revoke="${t.id}" data-name="${t.name}">ביטול</button></div>
            </div>`) : html`<div class="row"><span class="muted">אין עדיין טוקנים</span></div>`}</div>
        <p class="fine">המדריך המלא: <a href="https://github.com/klempor/academic-dashboard/blob/main/docs/API.md" target="_blank" rel="noopener">docs/API.md</a></p>`;

    const sheet = openSheet({ title: 'גישה לסוכני AI 🤖', size: 'wide', done: 'סיום', cancel: false, body: html`<p class="muted">טוען…</p>` });
    const refresh = async () => {
        try { tokens = await app.sync.listAgentTokens(); loadError = ''; } catch (e) { loadError = e.message; }
        sheet.setBody(render());
    };
    wireCopy(sheet.body);
    sheet.body.addEventListener('submit', async e => {
        e.preventDefault();
        const f = new FormData(e.target);
        const btn = e.target.querySelector('button[type=submit]');
        btn.disabled = true;
        try {
            created = await app.sync.createAgentToken(String(f.get('name') || '').trim() || 'סוכן', String(f.get('scope')));
            await refresh();
            sheet.body.querySelector('.token-reveal')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            confetti(btn, { count: 16, emoji: ['🤖', '✨'] });
        } catch (err) {
            toast(err.message, { icon: 'alert' });
            btn.disabled = false;
        }
    });
    sheet.body.addEventListener('click', async e => {
        const b = e.target.closest('[data-revoke]');
        if (!b) return;
        const ok = await confirmDialog({ title: `לבטל את "${b.dataset.name}"?`, message: 'סוכן שמשתמש בטוקן הזה יאבד גישה מיד.', confirm: 'ביטול הטוקן', destructive: true, cancel: 'השארה' });
        if (!ok) return;
        try {
            await app.sync.deleteAgentToken(b.dataset.revoke);
            if (created?.id === b.dataset.revoke) created = null;
            await refresh();
            toast('הטוקן בוטל', { icon: 'trash' });
        } catch (err) {
            toast(err.message, { icon: 'alert' });
        }
    });
    refresh();
}

// ------------------------------------------------------------------ calendar feed

export async function calendarFeedSheet(app) {
    if (await needSignIn(app, () => calendarFeedSheet(app))) return;
    const ok = await confirmDialog({
        title: 'יומן שמתעדכן לבד 📆',
        message: 'ניצור כתובת פרטית שיומן Google או Apple יכולים להירשם אליה. כל שינוי בסמי יופיע ביומן תוך כמה שעות. מי שיש לו את הכתובת יכול לראות את לוח הזמנים שלך, אז לא משתפים אותה.',
        confirm: 'יצירת כתובת',
    });
    if (!ok) return;
    let t;
    try {
        t = await app.sync.createAgentToken('יומן', 'read');
    } catch (e) {
        toast(e.message, { icon: 'alert' });
        return;
    }
    const url = `${apiBase()}/v1/agent/calendar.ics?key=${t.token}`;
    const webcal = url.replace(/^https:/, 'webcal:');
    const sheet = openSheet({
        title: 'מנוי ליומן',
        done: 'סיום',
        cancel: false,
        body: html`
            <a class="btn btn-filled btn-block" href="${webcal}">${icon('calendar-plus', 'icon-sm')}פתיחה ביומן של אפל / Outlook</a>
            <div style="height:12px"></div>
            ${copyField(url, html`<strong>Google Calendar</strong>: במחשב, "יומנים אחרים" ← + ← "מכתובת URL", ומדביקים`)}
            <p class="fine">אפשר לבטל את המנוי בכל רגע ב"גישה לסוכני AI" (הטוקן בשם "יומן").</p>`,
    });
    wireCopy(sheet.body);
}
