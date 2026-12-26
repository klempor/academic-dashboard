// Turns a syllabus file into text, entirely on the device: PDF (pdf.js), Word (built in),
// photos and scans (Tesseract OCR), text and HTML. The readers load on demand from a CDN, so the
// app itself stays small; each file is checked against a fixed hash before it runs.
//
// Files are untrusted. Nothing in them is executed or loaded (no PDF scripts, no HTML scripts or
// images), sizes and times are bounded, and only plain text and table cells come out.

import { cleanSource, pdfItemsToText, letterRepair, MIN_SYLLABUS_CHARS } from '../core/syllabus.js';
import { pageRules, tableRows } from '../core/booklet.js';

const CDN = 'https://cdn.jsdelivr.net/npm/';
/** path on the CDN → SHA-384 of its content */
const READERS = {
    'pdfjs-dist@4.10.38/legacy/build/pdf.min.mjs': 'z/XbAtvhBXJoK+yvYimnFuTCF6/2wTCDSIFD09/HtIfwFtvDKOMdAe5Z3wOChkmW',
    'pdfjs-dist@4.10.38/legacy/build/pdf.worker.min.mjs': 'vbNBYP03jHFPlgtK4qSXtazEmGfmpTWlSsfq9OiU20MroW/Q9TbaEXiM7PpeWg+6',
    'tesseract.js@7.0.0/dist/tesseract.esm.min.js': 'fDdNU3AFf+hEiUiSjD96lSEFawtCYOWQFSrFyHZOkX2jhwuUQKiSOAgWNfuKg4B6',
    'tesseract.js@7.0.0/dist/worker.min.js': 'iUyp1FxLBc4DYaSwxT1/G6elMdSh3vvQffNSmMiySoXDpk2XfS9ZcM4RjPSiqiw3',
};
const MAX_FILE = 25 * 1024 * 1024;
const MAX_PAGES = 200; // course booklets run to 80 pages and more
const MAX_SCANNED_PAGES = 5;
const MAX_PAGE_ITEMS = 6000;            // a dense page has about 1,500 pieces of text
const MAX_TEXT = 1_000_000;
const MAX_INFLATED = 30 * 1024 * 1024;  // a small ZIP can unpack to gigabytes
const MAX_PIXELS = 40e6;
const PDF_TIME = 60_000, OCR_TIME = 180_000;

export const ACCEPT = '.pdf,.docx,.txt,.md,.html,.htm,.csv,.json,image/png,image/jpeg,image/webp,image/heic,image/gif,image/bmp';

const loaded = new Map();
/** A reader's code as a local URL, only if it is exactly the expected file. */
function readerURL(path) {
    if (!loaded.has(path)) {
        const url = fetch(CDN + path, { integrity: `sha384-${READERS[path]}`, credentials: 'omit', referrerPolicy: 'no-referrer' })
            .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
            .then(code => URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
        url.catch(() => loaded.delete(path));
        loaded.set(path, url);
    }
    return loaded.get(path);
}
async function load(main, worker) {
    try {
        const [url, workerURL] = await Promise.all([readerURL(main), readerURL(worker)]);
        return { mod: await import(url), workerURL };
    } catch { throw new Error('לא הצלחתי לטעון את קורא הקבצים. בדקו את החיבור לאינטרנט'); }
}

/** Stops waiting for a file that takes unreasonably long, and releases what it holds. */
function within(ms, work, stop = () => {}) {
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => { reject(new Error('הקובץ מורכב מדי ולא הצלחתי לקרוא אותו בזמן סביר')); stop(); }, ms); });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** @returns {{ text, rows?: string[][], ocr: boolean, confidence?: number }} rows = cells of schedule tables */
export async function readDocument(file, onProgress = () => {}) {
    const doc = await open(file, onProgress);
    return { ...doc, text: cleanSource(doc.text), ...(doc.rows ? { rows: doc.rows.slice(0, 2000) } : {}) };
}

async function open(file, onProgress) {
    if (file.size > MAX_FILE) throw new Error('הקובץ גדול מדי (מעל 25MB)');
    const name = (file.name || '').toLowerCase();
    if (file.type === 'application/pdf' || name.endsWith('.pdf')) return readPDF(file, onProgress);
    if (file.type === 'image/svg+xml' || name.endsWith('.svg')) throw new Error('סוג הקובץ לא נתמך. אפשר PDF, Word, תמונה או טקסט');
    if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/.test(name)) return readImage(await imageCanvas(file), onProgress);
    if (name.endsWith('.docx')) return { ...readDocxXML(await docxXML(file)), ocr: false };
    if (/\.html?$/.test(name)) return { ...readHTML(await file.text()), ocr: false };
    if (file.type.startsWith('text/') || /\.(txt|md|csv|json)$/.test(name)) return { text: await file.text(), ocr: false };
    if (name.endsWith('.doc')) throw new Error('קובצי Word ישנים (.doc) לא נתמכים. שמרו כ-PDF או כ-docx ונסו שוב');
    if (/\.(xlsx?|ods)$/.test(name)) throw new Error('קובץ אקסל לא נתמך, אבל אפשר לסמן בו את הטבלה, להעתיק ולהדביק בתיבת הטקסט');
    throw new Error('סוג הקובץ לא נתמך. אפשר PDF, Word, תמונה או טקסט');
}

// ------------------------------------------------------------------ PDF

async function readPDF(file, onProgress) {
    onProgress('פותח את ה-PDF');
    const { mod: pdfjs, workerURL } = await load('pdfjs-dist@4.10.38/legacy/build/pdf.min.mjs', 'pdfjs-dist@4.10.38/legacy/build/pdf.worker.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = workerURL;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, enableXfa: false, stopAtErrors: false, maxImageSize: MAX_PIXELS, verbosity: 0 });
    const content = await within(PDF_TIME, pdfContent(pdfjs, task, onProgress), () => task.destroy()).finally(() => task.destroy());
    return content.canvases ? ocr(content.canvases, onProgress) : content;
}

async function pdfContent(pdfjs, task, onProgress) {
    let doc;
    try { doc = await task.promise; } catch (e) {
        throw new Error(e?.name === 'PasswordException' ? 'הקובץ מוגן בסיסמה. שמרו עותק בלי סיסמה ונסו שוב' : 'לא הצלחתי לפתוח את ה-PDF');
    }
    const items = [];
    const n = Math.min(doc.numPages, MAX_PAGES);
    let size = 0;
    for (let i = 1; i <= n && size < MAX_TEXT; i++) {
        const page = (await (await doc.getPage(i)).getTextContent()).items.slice(0, MAX_PAGE_ITEMS);
        size += page.reduce((sum, it) => sum + (it.str?.length || 0), 0);
        items.push(page);
    }
    const repair = letterRepair(items.map(list => list.map(it => it.str || '').join(' ')).join(' '));
    for (const it of items.flat()) if (it.str) it.str = repair(it.str);
    const pages = items.map(pdfItemsToText);
    const text = pages.join('\n').trim();
    // Real text has letters; scans have none, and broken fonts give symbols.
    const letters = (text.match(/[\u0590-\u05ffA-Za-z]/g) || []).length;
    if (letters >= Math.max(MIN_SYLLABUS_CHARS, text.length * 0.3)) {
        const rows = [];
        for (let i = 0; i < pages.length && rows.length < 2000; i++) {
            if (!/שבוע/.test(pages[i]) || (pages[i].match(/\d{1,2}[./]\d{1,2}/g) || []).length < 4) continue;
            rows.push(...tableRows(items[i], pageRules(await (await doc.getPage(i + 1)).getOperatorList(), pdfjs.OPS)));
        }
        return { text, rows, ocr: false };
    }

    const canvases = [];
    for (let i = 1; i <= Math.min(doc.numPages, MAX_SCANNED_PAGES); i++) {
        onProgress(`מכין עמוד ${i}`);
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(3, 1800 / base.width, 4000 / base.height) });
        if (viewport.width < 40 || viewport.height < 40) continue; // nothing readable, and the readers choke on it
        const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(viewport.width), height: Math.round(viewport.height) });
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        canvases.push(canvas);
    }
    if (!canvases.length) return { text, rows: [], ocr: false };
    return { canvases };
}

// ------------------------------------------------------------------ images

async function imageCanvas(file) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error('לא הצלחתי לפתוח את התמונה. נסו צילום מסך או JPG'); }
    if (bitmap.width * bitmap.height > 4 * MAX_PIXELS) { bitmap.close(); throw new Error('התמונה גדולה מדי. נסו צילום מסך או JPG'); }
    // Small screenshots read better enlarged; huge photos only waste time.
    const longest = Math.max(bitmap.width, bitmap.height);
    const scale = longest > 2600 ? 2600 / longest : bitmap.width < 1000 ? Math.min(2, 2000 / longest) : 1;
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas;
}

/** A schedule is usually a ruled table, whose lines confuse the reader: read it cell by cell. */
async function readImage(canvas, onProgress) {
    const grid = findGrid(canvas);
    if (!grid) return ocr([canvas], onProgress);
    const { boxes, top, bottom } = grid;
    const cells = boxes.flatMap((row, r) => row.map((box, c) => ({ box, r, c }))).filter(x => x.box.ink);
    const outside = [[0, top], [bottom, canvas.height]].filter(([a, b]) => b - a > 24).map(([a, b]) => crop(canvas, 0, a, canvas.width, b, 1));
    const doc = await ocr([...outside, ...cells.map(({ box }) => crop(canvas, box.x0, box.y0, box.x1, box.y1, 2))], onProgress, outside.length);
    const rows = boxes.map(row => row.map(() => ''));
    cells.forEach(({ r, c }, i) => { rows[r][c] = doc.texts[outside.length + i].trim(); });
    return { ...doc, rows, text: [...doc.texts.slice(0, outside.length), ...rows.map(r => r.map(c => c.replace(/\s+/g, ' ')).join(' | '))].join('\n') };
}

function crop(canvas, x0, y0, x1, y1, scale) {
    const pad = 12, w = x1 - x0, h = y1 - y0;
    const out = Object.assign(document.createElement('canvas'), { width: Math.round(w * scale) + pad * 2, height: Math.round(h * scale) + pad * 2 });
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, x0, y0, w, h, pad, pad, w * scale, h * scale);
    return out;
}

/** The lines of a straight table (screenshot or scan) → its cells, right to left; null when there is none. */
function findGrid(canvas) {
    const { width: w, height: h } = canvas;
    const px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const dark = new Uint8Array(w * h);
    for (let i = 0; i < dark.length; i++) dark[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10 < 185 ? 1 : 0;
    const longest = (n, at) => { let best = 0, run = 0; for (let i = 0; i < n; i++) { run = at(i) ? run + 1 : 0; if (run > best) best = run; } return best; };
    const lines = (n, isLine) => { const out = []; for (let i = 0; i < n; i++) if (isLine(i)) { if (out.length && i - out.at(-1)[1] <= 2) out.at(-1)[1] = i; else out.push([i, i]); } return out; };
    const across = lines(h, y => longest(w, x => dark[y * w + x]) > Math.max(150, w * 0.3)).filter(l => l[1] - l[0] < 12);
    if (across.length < 4) return null;
    const top = across[0][0], bottom = across.at(-1)[1];
    const down = lines(w, x => longest(bottom - top, y => dark[(top + y) * w + x]) > (bottom - top) * 0.5).filter(l => l[1] - l[0] < 12);
    if (down.length < 3 || down.length > 14 || (across.length - 1) * (down.length - 1) > 400) return null;
    const boxes = [];
    for (let r = 0; r + 1 < across.length; r++) {
        const row = [];
        for (let c = down.length - 2; c >= 0; c--) {
            const box = { x0: down[c][1] + 2, x1: down[c + 1][0] - 1, y0: across[r][1] + 2, y1: across[r + 1][0] - 1, ink: 0 };
            for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) box.ink += dark[y * w + x];
            if (box.ink < 12 || box.x1 - box.x0 < 8 || box.y1 - box.y0 < 8) box.ink = 0;
            row.push(box);
        }
        boxes.push(row);
    }
    return { boxes, top, bottom };
}

/** @param pages  how many of the canvases are whole pages; the rest are table cells */
async function ocr(canvases, onProgress, pages = canvases.length) {
    onProgress('טוען את קורא העברית');
    if (canvases.some(c => c.width < 24 || c.height < 24)) throw new Error('התמונה קטנה מדי לקריאה');
    const { mod, workerURL } = await load('tesseract.js@7.0.0/dist/tesseract.esm.min.js', 'tesseract.js@7.0.0/dist/worker.min.js');
    const { createWorker } = mod.default || mod;
    let at = 0;
    const cells = canvases.length > pages;
    const worker = await createWorker(['heb', 'eng'], 1, { // the Hebrew model alone misreads digits
        workerPath: workerURL, workerBlobURL: false,
        logger: m => { if (m.status === 'recognizing text') onProgress(cells ? `קורא ${Math.round(((at + m.progress) / canvases.length) * 100)}%` : `${pages > 1 ? `עמוד ${at + 1} מתוך ${pages}, ` : ''}קורא ${Math.round(m.progress * 100)}%`); },
    });
    const read = async () => {
        const texts = [];
        let confidence = 0;
        for (const canvas of canvases) {
            if (at === pages) await worker.setParameters({ tessedit_pageseg_mode: '6' }); // one block of text
            const { data } = await worker.recognize(canvas);
            texts.push(data.text.replace(/[\u200e\u200f]/g, ''));
            confidence += data.confidence;
            at++;
        }
        return { text: texts.join('\n'), texts, ocr: true, confidence: Math.round(confidence / canvases.length) };
    };
    return within(OCR_TIME, read()).finally(() => worker.terminate());
}

// ------------------------------------------------------------------ Word

/** Web page or pasted rich text → text and table cells. */
export function readHTML(source) {
    // A parsed document is inert: its scripts don't run and its images don't load.
    const body = new DOMParser().parseFromString(String(source).slice(0, 4 * MAX_TEXT), 'text/html').body;
    body.querySelectorAll('script,style,template,noscript,iframe,object').forEach(el => el.remove());
    body.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
    const rows = [...body.querySelectorAll('tr')].slice(0, 2000).filter(tr => !tr.querySelector('table'))
        .map(tr => [...tr.cells].map(td => td.textContent.slice(0, 2000).replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim()));
    body.querySelectorAll('p,div,li,tr,h1,h2,h3,h4').forEach(el => el.append('\n'));
    body.querySelectorAll('td,th').forEach(el => el.append(' '));
    return { rows, text: body.textContent.replace(/[^\S\n]+/g, ' ').replace(/\n[ \n]*\n/g, '\n').trim() };
}

/** A .docx is a ZIP; read word/document.xml with the browser's own inflate. */
async function docxXML(file) {
    const bad = () => new Error('לא הצלחתי לפתוח את קובץ ה-Word. שמרו כ-PDF ונסו שוב');
    const buf = await file.arrayBuffer();
    try { return await zipEntry(buf, 'word/document.xml') ?? Promise.reject(bad()); } catch (e) { throw e.tooBig ? e : bad(); }
}

async function zipEntry(buf, wanted) {
    const view = new DataView(buf);
    let eocd = buf.byteLength - 22;
    while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
    if (eocd < 0) return null;
    let at = view.getUint32(eocd + 16, true);
    for (let i = view.getUint16(eocd + 10, true); i > 0 && at + 46 <= buf.byteLength; i--) {
        const method = view.getUint16(at + 10, true);
        const size = view.getUint32(at + 20, true);
        const nameLen = view.getUint16(at + 28, true);
        const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen));
        const local = view.getUint32(at + 42, true);
        if (name === wanted) {
            const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
            const data = new Blob([new Uint8Array(buf, start, size)]);
            return method === 0 ? data.text() : boundedText(data.stream().pipeThrough(new DecompressionStream('deflate-raw')));
        }
        at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return null;
}

/** Unpacks up to a limit, so that a "ZIP bomb" is dropped instead of filling the memory. */
async function boundedText(stream) {
    const reader = stream.getReader(), decoder = new TextDecoder();
    let out = '', size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return out + decoder.decode();
        size += value.length;
        if (size > MAX_INFLATED) { reader.cancel().catch(() => {}); throw Object.assign(new Error('קובץ ה-Word גדול מדי'), { tooBig: true }); }
        out += decoder.decode(value, { stream: true });
    }
}

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const plain = parts => parts.join('').replace(/&(lt|gt|quot|apos|amp);/g, (m, e) => ENTITIES[e])
    .replace(/[^\S\n]+/g, ' ').replace(/ \| \n/g, '\n').replace(/\n{2,}/g, '\n').trim();

/** word/document.xml → text (cells joined with " | ") and table cells. One pass over the tags. */
export function readDocxXML(xml) {
    const out = [], rows = [], open = []; // open = tables' rows and cells we are inside of
    let skip = 0;
    for (const part of String(xml).split('<')) {
        const gt = part.indexOf('>');
        const tag = gt < 0 ? '' : /^\/?w:[a-zA-Z]+/.exec(part.slice(0, 30))?.[0] || '';
        const closed = part[gt - 1] === '/';
        if (tag === 'w:instrText' || tag === 'w:delText') { if (!closed) skip++; }
        else if (tag === '/w:instrText' || tag === '/w:delText') skip = Math.max(0, skip - 1);
        else if (tag === 'w:tab') out.push(' ');
        else if (tag === 'w:br') out.push('\n');
        else if (tag === 'w:tr' && !closed) open.push({ row: [] });
        else if (tag === 'w:tc' && !closed) open.push({ from: out.length });
        else if (tag === '/w:p') out.push('\n');
        else if (tag === '/w:tc') {
            const cell = open.at(-1)?.from === undefined ? null : open.pop();
            if (out.at(-1) === '\n') out.pop();
            // Cells nested several tables deep are not schedules; skipping them keeps this linear.
            if (cell && open.length < 6) open.at(-1)?.row?.push(plain(out.slice(cell.from)));
            out.push(' | ');
        } else if (tag === '/w:tr') {
            const row = open.at(-1)?.row ? open.pop().row : null;
            if (row?.length) rows.push(row);
            out.push('\n');
        }
        const tail = gt < 0 ? '' : part.slice(gt + 1);
        if (tail && !skip) out.push(tail);
    }
    return { text: plain(out), rows };
}
