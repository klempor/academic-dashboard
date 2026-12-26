// Syllabus text → course JSON with Workers AI. The app extracts the text on the device, so files
// never reach the server; the text is not stored either.

import { fail } from './http.js';
import { SYLLABUS_PROMPT, MAX_SYLLABUS_CHARS, MIN_SYLLABUS_CHARS, extractJSON, draftsFromAI, draftIsEmpty, hebrewQuotes } from '../../js/core/syllabus.js';
import { isValidISODate } from '../../js/core/dates.js';

export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const USER_DAILY = 15;
export const TOTAL_DAILY = 120; // ≈ 60–80 neurons each, inside the 10,000 free neurons a day

const AI_TIMEOUT = 50_000;

const quotaMessage = 'המכסה היומית של קריאת סילבוסים נגמרה. היא מתחדשת בכל לילה, ובינתיים אפשר להשתמש ב-ChatGPT או Claude שלכם (כפתור "עם ה-AI שלי")';

async function count(db, userId, day, limit) {
    const row = await db.prepare(`INSERT INTO ai_usage (user_id, day, n) VALUES (?, ?, 1)
        ON CONFLICT (user_id, day) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n`).bind(userId, day, limit).first();
    return row ? row.n : null;
}
const refund = (db, userId, day) => db.batch([userId, '*'].map(id => db.prepare('UPDATE ai_usage SET n = MAX(0, n - 1) WHERE user_id = ? AND day = ?').bind(id, day)));

export async function readSyllabus(env, userId, body, now) {
    const text = String(body?.text || '').trim();
    if (text.length < MIN_SYLLABUS_CHARS) fail(400, 'no_text', 'לא נמצא מספיק טקסט לקריאה');
    if (!env.AI) fail(503, 'ai_off', 'קריאת סילבוסים לא פעילה בשרת הזה');
    const semester = isValidISODate(body.semesterStart) ? { startDate: body.semesterStart } : null;

    const day = now.toISOString().slice(0, 10);
    const used = await count(env.DB, userId, day, USER_DAILY);
    if (used === null) fail(429, 'user_quota', `אפשר לקרוא עד ${USER_DAILY} סילבוסים ביום. נסו שוב מחר, או השתמשו ב-AI שלכם`);
    if (await count(env.DB, '*', day, TOTAL_DAILY) === null) {
        await env.DB.prepare('UPDATE ai_usage SET n = n - 1 WHERE user_id = ? AND day = ?').bind(userId, day).run();
        fail(503, 'ai_quota', quotaMessage);
    }
    if (used === 1) await env.DB.prepare('DELETE FROM ai_usage WHERE day < ?').bind(new Date(now - 3 * 864e5).toISOString().slice(0, 10)).run();

    const source = text.slice(0, MAX_SYLLABUS_CHARS);
    let reply;
    try {
        const run = env.AI.run(MODEL, {
            messages: [
                { role: 'system', content: SYLLABUS_PROMPT },
                { role: 'user', content: `${semester ? `The student's semester starts on ${semester.startDate}.\n` : ''}<document>\n${hebrewQuotes(source)}\n</document>` },
            ],
            temperature: 0,
            max_tokens: 8000,
            chat_template_kwargs: { enable_thinking: false },
        });
        let timer;
        const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), AI_TIMEOUT); });
        reply = await Promise.race([run, timeout]).finally(() => clearTimeout(timer));
    } catch (e) {
        console.error('ai', String(e?.message || e).slice(0, 300));
        await refund(env.DB, userId, day);
        if (/neuron|quota|allocation|\b(4006|3036)\b/i.test(String(e?.message))) fail(503, 'ai_quota', quotaMessage);
        fail(502, 'ai_failed', 'ה-AI עמוס כרגע ולא הספיק לקרוא את הסילבוס. נסו שוב בעוד רגע');
    }
    const out = extractJSON(reply?.choices?.[0]?.message?.content ?? reply?.response);
    const drafts = out ? draftsFromAI(out, { sourceText: source, semester }).filter(d => !draftIsEmpty(d) || d.code) : [];
    if (!drafts.length) fail(422, 'nothing_found', 'לא זיהיתי כאן פרטי קורס. נסו קובץ אחר, או צילום ברור יותר');
    return { drafts, truncated: text.length > MAX_SYLLABUS_CHARS, left: USER_DAILY - used };
}
