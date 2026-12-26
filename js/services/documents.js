// Turns a syllabus file into text, entirely on the device: PDF (pdf.js), Word (built in),
// photos and scans (Tesseract OCR), text and HTML. The readers load on demand from a CDN,
// pinned to exact versions, so the app itself stays small.

import { pdfItemsToText, letterRepair, MIN_SYLLABUS_CHARS } from '../core/syllabus.js';
import { pageRules, tableRows } from '../core/booklet.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/';
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.esm.min.js';
const MAX_FILE = 25 * 1024 * 1024;
const MAX_PAGES = 200; // course booklets run to 80 pages and more
const MAX_SCANNED_PAGES = 5;

export const ACCEPT = '.pdf,.docx,.txt,.md,.html,.htm,.csv,.json,image/*';

const load = url => import(url).catch(() => { throw new Error('לא הצלחתי לטעון את קורא הקבצים. בדקו את החיבור לאינטרנט'); });

/** @returns {{ text, rows?: string[][], ocr: boolean, confidence?: number }} rows = cells of schedule tables */
export async function readDocument(file, onProgress = () => {}) {
    if (file.size > MAX_FILE) throw new Error('הקובץ גדול מדי (מעל 25MB)');
    const name = (file.name || '').toLowerCase();
    if (file.type === 'application/pdf' || name.endsWith('.pdf')) return readPDF(file, onProgress);
    if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/.test(name)) return ocr([await imageCanvas(file)], onProgress);
    if (name.endsWith('.docx')) { const xml = await docxXML(file); return { text: docxText(xml), rows: docxRows(xml), ocr: false }; }
    if (/\.html?$/.test(name)) return { ...readHTML(await file.text()), ocr: false };
    if (file.type.startsWith('text/') || /\.(txt|md|csv|json)$/.test(name)) return { text: await file.text(), ocr: false };
    if (name.endsWith('.doc')) throw new Error('קובצי Word ישנים (.doc) לא נתמכים. שמרו כ-PDF או כ-docx ונסו שוב');
    if (/\.(xlsx?|ods)$/.test(name)) throw new Error('קובץ אקסל לא נתמך, אבל אפשר לסמן בו את הטבלה, להעתיק ולהדביק בתיבת הטקסט');
    throw new Error('סוג הקובץ לא נתמך. אפשר PDF, Word, תמונה או טקסט');
}

// ------------------------------------------------------------------ PDF

async function readPDF(file, onProgress) {
    onProgress('פותח את ה-PDF');
    const pdfjs = await load(`${PDFJS}pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.mjs`;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, verbosity: 0 });
    let doc;
    try { doc = await task.promise; } catch (e) {
        throw new Error(e?.name === 'PasswordException' ? 'הקובץ מוגן בסיסמה. שמרו עותק בלי סיסמה ונסו שוב' : 'לא הצלחתי לפתוח את ה-PDF');
    }
    try {
        const items = [];
        const n = Math.min(doc.numPages, MAX_PAGES);
        for (let i = 1; i <= n; i++) items.push((await (await doc.getPage(i)).getTextContent()).items);
        const repair = letterRepair(items.map(list => list.map(it => it.str || '').join(' ')).join(' '));
        for (const it of items.flat()) if (it.str) it.str = repair(it.str);
        const pages = items.map(pdfItemsToText);
        const text = pages.join('\n').trim();
        // Real text has letters; scans have none, and broken fonts give symbols.
        const letters = (text.match(/[\u0590-\u05ffA-Za-z]/g) || []).length;
        if (letters >= Math.max(MIN_SYLLABUS_CHARS, text.length * 0.3)) {
            const rows = [];
            for (let i = 0; i < n; i++) {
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
            const viewport = page.getViewport({ scale: Math.min(3, 1800 / base.width) });
            const canvas = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            canvases.push(canvas);
        }
        return await ocr(canvases, onProgress);
    } finally {
        task.destroy();
    }
}

// ------------------------------------------------------------------ images

async function imageCanvas(file) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error('לא הצלחתי לפתוח את התמונה. נסו צילום מסך או JPG'); }
    // Small screenshots read better enlarged; huge photos only waste time.
    const longest = Math.max(bitmap.width, bitmap.height);
    const scale = longest > 2600 ? 2600 / longest : bitmap.width < 1000 ? Math.min(2, 2000 / longest) : 1;
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas;
}

async function ocr(canvases, onProgress) {
    onProgress('טוען את קורא העברית');
    const mod = await load(TESSERACT);
    const { createWorker } = mod.default || mod;
    let page = 1;
    const worker = await createWorker('heb', 1, {
        logger: m => { if (m.status === 'recognizing text') onProgress(`${canvases.length > 1 ? `עמוד ${page} מתוך ${canvases.length}, ` : ''}קורא ${Math.round(m.progress * 100)}%`); },
    });
    try {
        const texts = [];
        let confidence = 0;
        for (const canvas of canvases) {
            const { data } = await worker.recognize(canvas);
            texts.push(data.text);
            confidence += data.confidence;
            page++;
        }
        return { text: texts.join('\n').replace(/[\u200e\u200f]/g, ''), ocr: true, confidence: Math.round(confidence / canvases.length) };
    } finally {
        worker.terminate();
    }
}

// ------------------------------------------------------------------ Word

/** Web page or pasted rich text → text and table cells. */
export function readHTML(source) {
    const body = new DOMParser().parseFromString(source, 'text/html').body;
    body.querySelectorAll('script,style').forEach(el => el.remove());
    body.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
    const rows = [...body.querySelectorAll('tr')].filter(tr => !tr.querySelector('table'))
        .map(tr => [...tr.cells].map(td => td.textContent.replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()));
    body.querySelectorAll('p,div,li,tr,h1,h2,h3,h4').forEach(el => el.append('\n'));
    body.querySelectorAll('td,th').forEach(el => el.append(' '));
    return { rows, text: body.textContent.replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim() };
}

/** A .docx is a ZIP; read word/document.xml with the browser's own inflate. */
async function docxXML(file) {
    const bad = () => new Error('לא הצלחתי לפתוח את קובץ ה-Word. שמרו כ-PDF ונסו שוב');
    const buf = await file.arrayBuffer();
    const view = new DataView(buf);
    let eocd = buf.byteLength - 22;
    while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
    if (eocd < 0) throw bad();
    let at = view.getUint32(eocd + 16, true);
    for (let i = view.getUint16(eocd + 10, true); i > 0 && at + 46 <= buf.byteLength; i--) {
        const method = view.getUint16(at + 10, true);
        const size = view.getUint32(at + 20, true);
        const nameLen = view.getUint16(at + 28, true);
        const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen));
        const local = view.getUint32(at + 42, true);
        if (name === 'word/document.xml') {
            const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
            const data = new Blob([new Uint8Array(buf, start, size)]);
            const xml = method === 0 ? await data.text() : await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
            return xml;
        }
        at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    throw bad();
}

export const docxRows = xml => [...xml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(r => [...r[0].matchAll(/<w:tc[ >][\s\S]*?<\/w:tc>/g)].map(c => docxText(c[0].replace(/<\/w:tc>$/, ''))));

export function docxText(xml) {
    return xml
        .replace(/<w:(?:instrText|delText)[^>]*>[\s\S]*?<\/w:(?:instrText|delText)>/g, '')
        .replace(/<\/w:p>\s*<\/w:tc>/g, ' | ').replace(/<\/w:tr>/g, '\n').replace(/<\/w:p>/g, '\n')
        .replace(/<w:tab\/>/g, ' ').replace(/<w:br[^>]*\/>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
        .replace(/[ \t]+/g, ' ').replace(/ \| \n/g, '\n').replace(/\n{2,}/g, '\n').trim();
}
