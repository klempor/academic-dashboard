// First run: no courses yet.
import { html } from '../ui/html.js';
import { icon, appMark } from '../ui/icons.js';
import { institutionOf } from '../services/catalog.js';
import { myInstitution, semesterRows, OTHER } from '../ui/institution.js';

const FEATURES = [
    { emoji: '🎯', color: 'var(--red)', title: 'קצב למידה חכם', text: 'יודעים בכל רגע איפה אתם ביחס לסילבוס, ומה צריך להשלים.' },
    { emoji: '📅', color: 'var(--blue)', title: 'לו״ז מאוחד', text: 'כל ההרצאות, התרגולים, ההגשות והבחינות במקום אחד, ומשם ליומן שלכם.' },
    { emoji: '🤖', color: 'var(--indigo)', title: 'מוכן לסוכני AI', text: 'בלחיצה אחת ChatGPT או Claude מקבלים את התמונה המלאה ובונים לכם תוכנית שבועית.' },
    { emoji: '🤝', color: 'var(--green)', title: 'מאגר קהילתי', text: 'קורסים ותוכניות לימוד מוכנים, שסטודנטים מכל הארץ הזינו.' },
    { emoji: '💯', color: 'var(--orange)', title: 'מחשבון ציונים', text: 'ממוצע משוקלל, וכמה צריך בבחינה כדי להגיע לציון היעד.' },
    { emoji: '🔒', color: 'var(--teal)', title: 'פרטי ומקומי', text: 'בלי הרשמה. הנתונים נשמרים אצלכם, עם גיבויים אוטומטיים.' },
];

export function render(app) {
    const index = app.catalog.index;
    const inst = myInstitution(app);
    const programs = index ? index.programs.filter(p => !inst || p.institution === inst.id) : [];

    return html`
        <div class="welcome">
            ${appMark('app-icon')}
            <h1>היי, אני סמי 👋</h1>
            <p class="lead">החבר שלך לסמסטר. אני מרכז את היחידות, ההגשות, השיעורים והבחינות של כל הקורסים, ואומר לך כל יום מה הכי חשוב לעשות.</p>

            <div class="welcome-options">
                ${index ? html`
                    <div class="section-label">🏫 איפה לומדים?</div>
                    <div class="inst-chips wrap" role="group" aria-label="המוסד שלי">
                        ${index.institutions.map(i => html`<button class="inst-chip" aria-pressed="${inst?.id === i.id ? 'true' : 'false'}" data-action="welcome-inst" data-id="${i.id}">${i.short || i.name}</button>`)}
                        <button class="inst-chip" aria-pressed="${app.state.semester.institution === OTHER ? 'true' : 'false'}" data-action="institution-open">אחר</button>
                    </div>
                    ${inst ? html`<div class="list" style="margin:12px 0 22px">${semesterRows(app, inst)}</div>` : html`<div class="section-foot" style="margin-bottom:18px">סמי יכוון לפי זה את תאריכי הסמסטר ואת החיפוש</div>`}` : ''}

                <div class="list with-icons" style="margin-bottom:18px">
                    <div class="row tappable" data-action="course-import" data-tab="uni" role="button" tabindex="0">
                        <div class="icon-badge" style="--c: var(--accent)">${icon('search')}</div>
                        <div class="row-main"><div class="row-title strong">סמי, תביא לי את הקורסים 🪄</div><div class="row-sub">ישר מהאוניברסיטה: שעות, מפגשים, בחינות ונושאים</div></div>
                        ${icon('chevron-forward', 'chevron')}
                    </div>
                    <div class="row tappable" data-action="course-import" data-tab="file" role="button" tabindex="0">
                        <div class="icon-badge" style="--c: var(--purple)">${icon('sparkles')}</div>
                        <div class="row-main"><div class="row-title strong">יש לי סילבוס או צילום 📄</div><div class="row-sub">סמי קורא PDF, Word או תמונה וממלא הכול לבד</div></div>
                        ${icon('chevron-forward', 'chevron')}
                    </div>
                </div>

                ${programs.length ? html`
                    <div class="section-label">⚡ התחלה מהירה: כל הקורסים של התואר</div>
                    <div class="list with-icons">${programs.map(p => html`
                        <div class="row tappable" data-action="program-open" data-id="${p.id}" role="button" tabindex="0">
                            <div class="icon-badge" style="--c: var(--indigo)">${icon('exam')}</div>
                            <div class="row-main"><div class="row-title strong">${p.name}</div><div class="row-sub">${institutionOf(index, p.institution)?.name || ''} · ${p.courses.length} קורסים</div></div>
                            ${icon('chevron-forward', 'chevron')}
                        </div>`)}
                    </div>` : ''}

                <div class="section-label" style="margin-top:18px">או בחרו דרך אחרת</div>
                <div class="list with-icons">
                    <a class="row tappable" href="#/catalog">
                        <div class="icon-badge" style="--c: var(--green)">${icon('catalog')}</div>
                        <div class="row-main"><div class="row-title strong">חיפוש קורס במאגר</div><div class="row-sub">${index ? `${index.courses.length} קורסים מוכנים, עם כל המפגשים, היחידות והמטלות` : 'קורסים מוכנים מהקהילה'}</div></div>
                        ${icon('chevron-forward', 'chevron')}
                    </a>
                    <div class="row tappable" data-action="course-new" role="button" tabindex="0">
                        <div class="icon-badge" style="--c: var(--blue)">${icon('plus')}</div>
                        <div class="row-main"><div class="row-title strong">יצירת קורס בעצמי</div><div class="row-sub">שם, צבע, ואז יחידות, מטלות ומפגשים</div></div>
                        ${icon('chevron-forward', 'chevron')}
                    </div>
                    <div class="row tappable" data-action="import-file" role="button" tabindex="0">
                        <div class="icon-badge" style="--c: var(--gray)">${icon('upload')}</div>
                        <div class="row-main"><div class="row-title strong">ייבוא מקובץ</div><div class="row-sub">קובץ קורס או גיבוי מלא</div></div>
                        ${icon('chevron-forward', 'chevron')}
                    </div>
                    <div class="row tappable" data-action="load-demo" role="button" tabindex="0">
                        <div class="icon-badge" style="--c: var(--orange)">${icon('sparkles')}</div>
                        <div class="row-main"><div class="row-title strong">רק להתרשם</div><div class="row-sub">טעינת סמסטר לדוגמה (אפשר למחוק בכל רגע)</div></div>
                        ${icon('chevron-forward', 'chevron')}
                    </div>
                </div>
            </div>

            <div class="feature-grid">
                ${FEATURES.map(f => html`<div class="card feature">
                    <div class="emoji-badge" style="--c: ${f.color}" aria-hidden="true">${f.emoji}</div>
                    <h3>${f.title}</h3>
                    <p>${f.text}</p>
                </div>`)}
            </div>
        </div>
    `;
}
