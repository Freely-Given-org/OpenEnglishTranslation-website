// Convert the OET ESFM source files into HTML for the Freenet Bible reader.
//
// The OET-RV and OET-LV number some Old Testament verses differently (the LV
// follows the Hebrew numbering). Both texts carry the same original-language
// word numbers (word¦123), so those are used to pair up the verses.
import fs from 'node:fs';
import path from 'node:path';

const OT =
    'GEN EXO LEV NUM DEU JOS JDG RUT SA1 SA2 KI1 KI2 CH1 CH2 EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZE DAN HOS JOL AMO OBA JNA MIC NAH HAB ZEP HAG ZEC MAL'.split(
        ' ',
    );
const NT =
    'MAT MRK LUK JHN ACT ROM CO1 CO2 GAL EPH PHP COL TH1 TH2 TI1 TI2 TIT PHM HEB JAM PE1 PE2 JN1 JN2 JN3 JDE REV'.split(
        ' ',
    );

/** The traditional names, for readers who don't know the OET ones yet */
const FAMILIAR_NAMES =
    'Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Song of Songs|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation'.split(
        '|',
    );

const SKIPPED = new Set(
    'id usfm ide rem h toc1 toc2 toc3 mt1 mt2 mt3 ie'.split(' '),
);
/** Headings from other translations, e.g., \zalts1, aren't shown with the text */
const isSkipped = (marker) =>
    SKIPPED.has(marker) || /^zalt[a-z]+\d?$/.test(marker);
const INTRO = new Set('is1 is2 ip im iot io1 io2'.split(' '));
const HEADINGS = new Set('ms1 mr s1 s2 s3 s4 r sr cl qa sp'.split(' '));
const PARAGRAPHS = new Set('p m mi nb pi1 q1 q2 q3 li1 li2 d'.split(' '));

/** What the symbol at the start of an \add field means: [CSS class, tooltip] */
const ADD_CLASSES = {
    '+': ['article', 'added article'],
    '=': ['copula', 'added copula'],
    '<': ['object', 'added direct object'],
    '>': ['extra', 'added implied info'],
    '≡': ['elided', 'added elided info'],
    '&': ['owner', 'added ‘owner’'],
    '@': ['referent', 'inserted referent'],
    '*': ['pronoun', 'used pronoun'],
    '#': ['number', 'changed number'],
    '%': ['person', 'changed person'],
    '^': ['negated', 'negated'],
    '!': ['trad', 'traditional name'],
    '≈': ['reword', 'reworded'],
    $: ['measure', 'updated measurement'],
};
const PARALLELS = {
    '≈': 'synonymous parallelism',
    '^': 'antithetic parallelism',
    '→': 'synthetic parallelism',
};
const CHAR_TAGS = {
    nd: ['<span class="nd">', '</span>'],
    wj: ['<span class="wj">', '</span>'],
    qs: ['<i class="qs">', '</i>'],
    sig: ['<i class="sig">', '</i>'],
    em: ['<em>', '</em>'],
    it: ['<i>', '</i>'],
    bk: ['<cite>', '</cite>'],
    bd: ['<b>', '</b>'],
    bdit: ['<b><i>', '</i></b>'],
    sc: ['<span class="sc">', '</span>'],
    sup: ['<sup>', '</sup>'],
    ior: ['<span class="ior">', '</span>'],
    zuntr: ['<s title="usually left untranslated">', '</s>'],
};
const NOTE_PARTS = { ft: '', xt: '', fl: 'b', fqa: 'i', fq: 'i', fk: 'b' };
const WORD_NUMBERS = /¦(\d+(?:\+\d+)*)/g;

const escapeHtml = (text) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const wordNumbers = (text) =>
    [...text.matchAll(WORD_NUMBERS)].flatMap((m) =>
        m[1].split('+').map(Number),
    );

function tidyText(text, version) {
    let result = text.replace(WORD_NUMBERS, '').replace(/'/g, '’');
    // The LV joins the parts of one Hebrew word with = or ÷, both shown as _
    if (version === 'LV') result = result.replace(/[=÷]/g, '_');
    return escapeHtml(result);
}

function noteToHtml(source, where) {
    let html = '';
    let reference = '';
    let open = '';
    for (const part of source.split(/(?=\\(?:fr|ft|fl|fqa|fq|fk|xo|xt) )/)) {
        const marker = part.match(/^\\(\w+) /)?.[1];
        const text = marker ? part.slice(marker.length + 2) : part;
        if (marker === 'fr' || marker === 'xo') {
            reference = text.trim().replace(/:$/, '');
            continue;
        }
        // The caller (usually +) comes before the first marker
        if (!marker) continue;
        if (open) html += `</${open}>`;
        open = NOTE_PARTS[marker];
        if (open) html += `<${open}>`;
        html += inlineToHtml(text, 'RV', { where }).html;
    }
    if (open) html += `</${open}>`;
    return { reference, html: html.trim() };
}

/**
 * Convert the text of one paragraph portion or verse.
 * Throws on any marker it doesn't know, so new ones can't be shown by mistake.
 */
export function inlineToHtml(source, version, { where = '', notes, colour }) {
    let html = '';
    const stack = [];
    let state = colour;
    const token =
        /\\fig .*?\\fig\*|\\f (.*?)\\f\*|\\x (.*?)\\x\*|\\jmp (.*?)\|link-href="([^"]*)"\\jmp\*|\\(z[0-5r])(?: |$)|\\\+?([a-z][a-z0-9]*)(\*| |$)/g;
    let last = 0;
    const addText = (text) => {
        let rest = text;
        // Symbols before a line of poetry show how it relates to the one before
        if (!html.replace(/<[^>]*>/g, '').trim() && !stack.length) {
            const parallel = rest.match(/^\s*([≈^→⇔])/);
            if (parallel) {
                rest = rest.trimStart().slice(1);
                // ⇔ (halves of the verse swapped) is only for our software
                const title = PARALLELS[parallel[1]];
                if (title)
                    html += `<sup class="par" title="${title}">${parallel[1]}</sup>`;
            }
        }
        html += tidyText(rest, version);
    };
    for (const match of source.matchAll(token)) {
        if (match.index > last) addText(source.slice(last, match.index));
        last = match.index + match[0].length;
        // Pictures aren't bundled: they have their own copyright
        if (match[0].startsWith('\\fig ')) continue;
        const [, footnote, xref, jumpText, jumpHref, z, name, ending] = match;
        if (footnote !== undefined || xref !== undefined) {
            if (!notes) throw new Error(`${where}: unexpected note`);
            const kind = footnote !== undefined ? 'fn' : 'xr';
            const note = noteToHtml(footnote ?? xref, where);
            notes[kind].push(note);
            const number = notes[kind].length;
            const label =
                kind === 'fn' ? number : '†' + (number > 1 ? number : '');
            const title = kind === 'fn' ? 'Footnote' : 'Cross-reference';
            html += `<a class="${kind}" id="${kind}r${number}" href="#${kind}${number}" aria-label="${title} ${number}">${label}</a>`;
        } else if (jumpText !== undefined) {
            html += `<a href="${escapeHtml(jumpHref)}">${tidyText(jumpText, version)}</a>`;
        } else if (z) {
            state = z === 'z0' ? undefined : z;
        } else if (ending === '*') {
            const opened = stack.pop();
            if (opened?.name !== name)
                throw new Error(
                    `${where}: \\${name}* closes \\${opened?.name}`,
                );
            html += opened.close;
        } else if (name === 'add') {
            const [, unsure, symbol] = source
                .slice(last)
                .match(/^(\??)([+=<>≡&@*#%^!≈$]?)/);
            last += unsure.length + symbol.length;
            const [cssClass, title] = ADD_CLASSES[symbol] ?? [
                'plain',
                'added info',
            ];
            html += `<span class="a ${cssClass}${unsure ? ' unsure' : ''}" title="${title}${unsure ? ' (less certain)' : ''}">`;
            stack.push({ name, close: '</span>' });
        } else if (/^z[1-5r]hilite$/.test(name)) {
            html += '<span class="hi">';
            stack.push({ name, close: '</span>' });
        } else if (CHAR_TAGS[name]) {
            html += CHAR_TAGS[name][0];
            stack.push({ name, close: CHAR_TAGS[name][1] });
        } else {
            throw new Error(`${where}: unknown marker \\${name}`);
        }
    }
    if (last < source.length) addText(source.slice(last));
    if (stack.length)
        throw new Error(`${where}: \\${stack.at(-1).name} isn't closed`);
    return { html, colour: state };
}

const readLines = (file) =>
    fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.trim());

function splitLine(line, where) {
    const match = line.match(/^\\(\w+)(?: (.*))?$/);
    if (!match) throw new Error(`${where}: can't parse “${line.slice(0, 40)}”`);
    return [match[1], match[2] ?? ''];
}

function readLV(file, book) {
    const verses = [];
    let chapter = 0;
    for (const line of readLines(file)) {
        const [marker, text] = splitLine(line, `LV ${book} ${chapter}`);
        if (marker === 'c') chapter = Number(text);
        else if (marker === 'v') {
            const [, verse, content] = text.match(/^(\S+) ?(.*)$/);
            verses.push({
                chapter,
                verse: Number(verse),
                words: wordNumbers(content.replace(/\\f .*?\\f\*/g, '')),
                // These only give the English verse number, and the RV shows that
                source: content.replace(
                    /\\f \+ \\fr \S+ \\ft Note: KJB: [^\\]*\\f\*/g,
                    '',
                ),
            });
        } else if (marker !== 'nb' && !isSkipped(marker))
            throw new Error(
                `LV ${book} ${chapter}: unknown marker \\${marker}`,
            );
    }
    return verses;
}

/** Split the RV into chapters, each a list of rows that can sit beside the LV. */
function readRV(file, book) {
    const chapters = new Map();
    const intro = [];
    const introNotes = { fn: [], xr: [] };
    const wordPlaces = new Map();
    const lastVerses = new Map(); // The end of each verse range, e.g., 14-16
    let title = book;
    let chapter = 0;
    let current;
    let verse = '0';
    let colour;
    let pending = [];
    let row;
    let block;

    // Headings are converted once it's known which chapter they belong to
    const takePending = () => {
        const headings = pending.map(({ marker, text }) => ({
            marker,
            html: inlineToHtml(text, 'RV', {
                where: `RV ${book} ${chapter} heading`,
                notes: current.notes,
            }).html,
        }));
        pending = [];
        return headings;
    };
    const startRow = () => {
        row = { headings: takePending(), blocks: [], verses: [] };
        current.rows.push(row);
    };
    const flushPendingInline = () => {
        // A heading in the middle of a verse stays within that verse's row
        if (!row) startRow();
        row.blocks.push(...takePending());
    };
    const addText = (text) => {
        const where = `RV ${book} ${chapter}:${verse}`;
        const result = inlineToHtml(text, 'RV', {
            where,
            notes: current.notes,
            colour,
        });
        colour = result.colour;
        if (colour) block.colour = colour;
        block.html += (block.html ? ' ' : '') + result.html;
        const [low, high] = verse.split('-').map(Number);
        for (const number of wordNumbers(
            text.replace(/\\[fx] .*?\\[fx]\*/g, ''),
        )) {
            if (!wordPlaces.has(number)) wordPlaces.set(number, []);
            wordPlaces.get(number).push([chapter, low, high ?? low]);
        }
    };

    for (const line of readLines(file)) {
        const where = `RV ${book} ${chapter}:${verse}`;
        const [marker, text] = splitLine(line, where);
        if (marker === 'h') title = text.trim().replace(/'/g, '’');
        if (isSkipped(marker)) continue;
        if (INTRO.has(marker)) {
            intro.push({
                marker,
                html: inlineToHtml(text, 'RV', {
                    where,
                    notes: introNotes,
                }).html,
            });
        } else if (marker === 'c') {
            chapter = Number(text);
            current = { chapter, rows: [], notes: { fn: [], xr: [] } };
            chapters.set(chapter, current);
            verse = '0';
            colour = row = block = undefined;
        } else if (HEADINGS.has(marker)) {
            pending.push({ marker, text });
            block = undefined;
        } else if (marker === 'b') {
            block = undefined;
            if (row?.blocks.length) row.blocks.at(-1).gap = true;
        } else if (PARAGRAPHS.has(marker)) {
            block = { marker, html: '', colour: undefined };
            if (marker === 'd') {
                startRow();
                row.verses.push(0);
                row.blocks.push(block);
            } else if (text.trim()) {
                flushPendingInline();
                row.blocks.push(block);
            }
            if (text.trim()) addText(text);
        } else if (marker === 'v') {
            const [, number, content] = text.match(/^(\S+) ?(.*)$/);
            if (!/^\d+(-\d+)?$/.test(number))
                throw new Error(`${where}: odd verse number ${number}`);
            verse = number;
            if (!block) block = { marker: 'p', html: '', colour: undefined };
            if (!block.html) {
                startRow();
                row.blocks.push(block);
            }
            const [low, high] = number.split('-').map(Number);
            lastVerses.set(`${chapter}:${low}`, high ?? low);
            for (let v = low; v <= (high ?? low); v++) row.verses.push(v);
            block.html += `${block.html ? ' ' : ''}<b class="v" id="v${low}">${number.replace('-', '–')}</b>`;
            addText(content);
        } else {
            throw new Error(`${where}: unknown marker \\${marker}`);
        }
    }
    if (pending.length) flushPendingInline();
    return { title, intro, introNotes, chapters, wordPlaces, lastVerses };
}

/** Work out which RV verse each LV verse belongs beside, by shared words. */
export function matchVerse(lvVerse, wordPlaces, rvHas) {
    const votes = new Map();
    for (const word of new Set(lvVerse.words)) {
        const seen = new Set();
        for (const [chapter, low] of wordPlaces.get(word) ?? [])
            seen.add(`${chapter}:${low}`);
        for (const place of seen) votes.set(place, (votes.get(place) ?? 0) + 1);
    }
    const same = `${lvVerse.chapter}:${lvVerse.verse}`;
    const best = [...votes].sort(
        (a, b) => b[1] - a[1] || (b[0] === same) - (a[0] === same),
    )[0]?.[0];
    if (best) return best.split(':').map(Number);
    if (rvHas(lvVerse.chapter, lvVerse.verse))
        return [lvVerse.chapter, lvVerse.verse];
    return undefined;
}

/** Whether an LV verse has the same number as the RV verse (or range) beside it */
export const sameNumber = (lvVerse, [chapter, first], last = first) =>
    lvVerse.chapter === chapter &&
    lvVerse.verse >= first &&
    lvVerse.verse <= last;

/** Whether an LV verse beside a Psalm title (verse 0) also has the RV's verse 1 */
export const includesVerse1 = (lvVerse, [chapter, first], wordPlaces) =>
    first === 0 &&
    lvVerse.words.some((word) =>
        wordPlaces.get(word)?.some(([c, v]) => c === chapter && v === 1),
    );

function buildBook(code, testament, folder) {
    const rv = readRV(
        path.join(folder, `translatedTexts/ReadersVersion/OET-RV_${code}.ESFM`),
        code,
    );
    const lvFolder =
        testament === 'OT' ? 'auto_edited_OT_ESFM' : 'auto_edited_VLT_ESFM';
    const lvVerses = readLV(
        path.join(folder, `derivedTexts/${lvFolder}/OET-LV_${code}.ESFM`),
        code,
    );
    const rowOf = new Map();
    for (const [chapter, { rows }] of rv.chapters)
        for (const row of rows) {
            row.lv = [];
            for (const verse of row.verses)
                rowOf.set(`${chapter}:${verse}`, row);
        }

    const pairs = [];
    let previous;
    for (const lvVerse of lvVerses) {
        const place =
            matchVerse(lvVerse, rv.wordPlaces, (c, v) =>
                rowOf.has(`${c}:${v}`),
            ) ?? previous;
        const row = place && rowOf.get(place.join(':'));
        if (!row)
            throw new Error(
                `LV ${code} ${lvVerse.chapter}:${lvVerse.verse} has no RV match`,
            );
        previous = place;
        pairs.push([lvVerse, place]);
        const current = rv.chapters.get(place[0]);
        const where = `LV ${code} ${lvVerse.chapter}:${lvVerse.verse}`;
        const { html } = inlineToHtml(lvVerse.source, 'LV', {
            where,
            notes: (current.lvNotes ??= { fn: [], xr: [] }),
        });
        // Show the chapter too wherever the Hebrew numbering is different
        const same = sameNumber(
            lvVerse,
            place,
            includesVerse1(lvVerse, place, rv.wordPlaces)
                ? 1
                : rv.lastVerses.get(place.join(':')),
        );
        const label = same
            ? `${lvVerse.verse}`
            : `${lvVerse.chapter}:${lvVerse.verse}`;
        row.lv.push({
            label,
            same,
            html: html.replaceAll('"fn', '"lfn').replaceAll('#fn', '#lfn'),
        });
    }

    // RV verses whose LV words are all in the previous LV verse share its row,
    // and so do Psalm titles that the LV has as part of its first verse
    for (const current of rv.chapters.values()) {
        const rows = [];
        for (const row of current.rows) {
            const before = rows.at(-1);
            if (!row.lv.length && before) {
                before.blocks.push(...row.headings, ...row.blocks);
                before.verses.push(...row.verses);
            } else if (before && !before.lv.length) {
                before.blocks.push(...row.headings, ...row.blocks);
                before.verses.push(...row.verses);
                before.lv = row.lv;
            } else rows.push(row);
        }
        current.rows = rows;
        current.lvNotes ??= { fn: [], xr: [] };
    }
    return {
        code,
        testament,
        title: rv.title,
        familiar: FAMILIAR_NAMES[[...OT, ...NT].indexOf(code)],
        intro: rv.intro,
        introNotes: rv.introNotes,
        chapters: [...rv.chapters.values()],
        pairs,
    };
}

let cache;
/** Read all 66 books. The result is kept, as every page needs it. */
export function loadBible(folder) {
    if (!fs.existsSync(path.join(folder, 'translatedTexts/ReadersVersion')))
        throw new Error(
            `No OET texts in ${folder}: set OET_DIR to the OpenEnglishTranslation--OET folder`,
        );
    cache ??= [
        ...OT.map((code) => buildBook(code, 'OT', folder)),
        ...NT.map((code) => buildBook(code, 'NT', folder)),
    ];
    return cache;
}
