// Files and pasted text come from strangers. These tests feed the readers hostile input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as B from '../js/core/booklet.js';
import * as S from '../js/core/syllabus.js';
import { readDocxXML } from '../js/services/documents.js';
import { html } from '../js/ui/html.js';
import { API_BASE } from '../js/config.js';

const fill = s => s.repeat(Math.ceil(200_000 / s.length));

test('input built to stall the patterns is read quickly', () => {
    const inputs = [fill(' '), fill('\t'), fill('\u2003'), `5 מאי${fill(' ')}`, fill(`ממ"ן 11${' '.repeat(3000)}x`), fill(' | '), fill('1.'), fill('(1.1-'), fill('שבוע 1 '), fill('ממ"ן 11 ')];
    for (const text of inputs) {
        const start = performance.now();
        B.parseBooklet({ text: `ממ"ן 11 1.1.2027\n${text}` }, { openu: true });
        S.classifyPaste(text);
        S.draftsFromAI({ courses: [{ name: 'x' }] }, { sourceText: text });
        readDocxXML(`<w:tr ><w:tc >${text}`);
        assert.ok(performance.now() - start < 3000, `slow on ${JSON.stringify(text.slice(0, 20))}`);
    }
    const start = performance.now();
    S.extractJSON(`{"a":${'['.repeat(60_000)}${']'.repeat(60_000)}`);
    readDocxXML('<w:tr ><w:tc >'.repeat(40_000));
    readDocxXML('<w:p '.repeat(100_000));
    assert.ok(performance.now() - start < 3000);
});

test('a file cannot flood the planner', () => {
    const lines = Array.from({ length: 9000 }, (_, i) => `שבוע ${(i % 90) + 1} (1.1.2027-7.1.2027): נושא ${i} ממ"ן ${i % 99} עד 3.2.2027`).join('\n');
    const d = B.parseBooklet({ text: lines }, { openu: true });
    assert.ok(d.units.length <= 80 && d.assignments.length <= 80 && d.meetingWeeks.length <= 80);
});

test('markup in a document stays text', () => {
    const evil = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    const d = B.parseBooklet({ text: `ממ"ן\nשבוע 1 (1.3.2027-5.3.2027): ${evil}\nממ"ן 11 עד 9.3.2027` }, { openu: true });
    const shown = String(html`<li title="${d.units[0].title}">${d.units[0].title}</li>`);
    assert.ok(!/<img|<script/.test(shown));
    const { text } = readDocxXML(`<w:p><w:r><w:t>&lt;img src=x onerror=alert(1)&gt; &amp;lt;</w:t></w:r></w:p>`);
    assert.equal(text, '<img src=x onerror=alert(1)> &lt;'); // decoded once, escaped again when shown
});

test('characters that disguise text are removed', () => {
    assert.equal(S.cleanSource('ממ"ן 11 \u202e7202.3.1\u202c a\u200bb\u0000c'), 'ממ"ן 11 7202.3.1 abc');
});

test('AI output: only links and dates that are really in the file, and no scripts', () => {
    const [d] = S.draftsFromAI({ courses: [{ name: 'x', __proto__: { polluted: 1 }, links: [{ title: 'a', url: 'javascript:alert(1)' }, { title: 'b', url: 'https://evil.example' }, { title: 'c', url: 'https://ok.example' }], assignments: [{ title: 'y', date: '2027-05-05' }] }] }, { sourceText: 'קורס https://ok.example 1.3.2027' });
    assert.deepEqual(d.links.map(l => l.url), ['https://ok.example']);
    assert.equal(d.assignments[0].date, '');
    S.draftsFromAI(S.extractJSON('{"courses":[{"name":"x","__proto__":{"polluted":1}}]}'));
    assert.equal({}.polluted, undefined);
});

test('Word reader: tables, several paragraphs in a cell, deleted text, broken files', () => {
    const p = t => `<w:p w:x="1"><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
    const doc = readDocxXML(`<w:body>${p('כותרת')}<w:tbl><w:tr w:r="1"><w:tc>${p('1')}</w:tc><w:tc><w:tcPr/>${p('ממ"ן 11')}${p('1.3.2027')}</w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl><w:delText>נמחק</w:delText>${p('סוף')}</w:body>`);
    assert.deepEqual(doc.rows, [['1', 'ממ"ן 11\n1.3.2027', '']]);
    assert.match(doc.text, /^כותרת\n1 \| ממ"ן 11\n1\.3\.2027/);
    assert.ok(!doc.text.includes('נמחק') && doc.text.endsWith('סוף'));
    for (const broken of ['', '<', '</w:tc></w:tr></w:tr>', '<w:tr><w:tc><w:tr>x']) assert.equal(typeof readDocxXML(broken).text, 'string');
});

test('page policy: inline scripts match their hashes, and the server is allowed', () => {
    const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(page)[1];
    const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => createHash('sha256').update(m[1]).digest('base64'));
    assert.equal(inline.length, 2);
    for (const h of inline) assert.ok(policy.includes(`'sha256-${h}'`), `index.html: update the script hash to sha256-${h}`);
    assert.ok(policy.includes(API_BASE), 'index.html: connect-src must include API_BASE');
    const scripts = /script-src ([^;]+)/.exec(policy)[1];
    assert.ok(!/unsafe-inline|'unsafe-eval'|https:\s|\*/.test(scripts));
});
