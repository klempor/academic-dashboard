// Choosing a course's emoji. Semi picks one by the subject; this is how the student changes it.

import { html } from './html.js';
import { icon } from './icons.js';
import { openSheet } from './overlay.js';
import { courseEmoji, guessEmoji, firstEmoji } from '../core/emoji.js';

const GROUPS = [
    ['לימודים', ['📘', '💻', '⚙️', '🤖', '🧩', '🌐', '🔐', '🧮', '📐', '🔢', '🎲', '📊', '⚛️', '⚡', '🧪', '🧬', '🔬', '🧠', '🩺', '🥗', '🌱', '🌍', '🔭', '🏗️', '📈', '💼', '⚖️', '🗳️', '🏛️', '📖', '✍️', '🗣️', '🤔', '👥', '🍎', '🎨', '🎵', '🎬']],
    ['סתם כי כיף', ['🚀', '🔥', '⭐', '🌈', '🦄', '🐙', '🦉', '🐱', '🐶', '🦖', '🍕', '☕', '🍩', '🌵', '🎯', '🏆', '👑', '💎']],
];

const button = (e, on) => html`<button type="button" class="emoji-pick" data-emoji="${e}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${e}">${e}</button>`;

/** @param auto  what Semi would choose; it comes first and means "keep following the subject" */
const choices = (current, auto) => html`
    <button type="button" class="emoji-auto" data-emoji="" aria-pressed="${current ? 'false' : 'true'}">
        <span class="emoji-auto-face" aria-hidden="true">${auto}</span>
        <span class="row-main"><strong>הבחירה של סמי</strong><span class="muted">לפי הנושא של הקורס</span></span>
        ${icon('check', 'icon-sm emoji-auto-check', 2.6)}
    </button>
    ${GROUPS.map(([title, list]) => html`<div><div class="section-label" style="margin:0 0 6px">${title}</div><div class="emoji-picks">${list.map(e => button(e, e === current))}</div></div>`)}
    <div class="field"><label for="emoji-own">או כל אימוג׳י אחר, מהמקלדת</label>
        <input class="input emoji-own" id="emoji-own" data-emoji-own value="${current && !GROUPS.some(g => g[1].includes(current)) ? current : ''}" placeholder="🦔" autocomplete="off" inputmode="text"></div>`;

/** @param course  { name, units?, emoji? }   @param onPick  gets the emoji, or '' for Semi's choice */
export function emojiSheet(course, onPick) {
    const sheet = openSheet({
        title: 'איזה אימוג׳י מתאים?', done: false, cancel: 'סגירה',
        body: html`<div class="vstack gap-16">
            <p class="muted" style="margin:0">ל"${course.name}"</p>
            ${choices(course.emoji || '', guessEmoji(course.name, course.units))}
        </div>`,
    });
    const pick = emoji => { sheet.close(); onPick(emoji); };
    sheet.body.addEventListener('click', e => {
        const el = e.target.closest('[data-emoji]');
        if (el) pick(el.dataset.emoji);
    });
    sheet.body.addEventListener('input', e => {
        if (!e.target.matches('[data-emoji-own]')) return;
        const emoji = firstEmoji(e.target.value);
        if (emoji) pick(emoji);
    });
    return sheet;
}

/**
 * The course's emoji as a button, and a line saying where it came from.
 * @param attrs  html`data-…` that the screen listens to
 */
export const emojiButton = (course, attrs, { size = '', style = '' } = {}) => html`<button type="button" class="avatar ${size} avatar-edit" style="${style}" ${attrs} aria-label="החלפת האימוג׳י של ${course.name}" title="החלפת אימוג׳י">${courseEmoji(course)}<span class="avatar-pen" aria-hidden="true">${icon('pencil', 'icon-xs')}</span></button>`;
export const emojiLine = (course, attrs) => html`<button type="button" class="emoji-line" ${attrs}>${course.emoji
    ? html`האימוג׳י שבחרת: ${course.emoji} <strong>שינוי</strong>`
    : html`בחרתי ${courseEmoji(course)} לפי הנושא. <strong>רוצה אחר?</strong>`}</button>`;
