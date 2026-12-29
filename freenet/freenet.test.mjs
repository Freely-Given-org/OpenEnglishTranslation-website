import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    includesVerse1,
    inlineToHtml,
    matchVerse,
    sameNumber,
} from './esfm.mjs';
import { relativeUrl } from './integration.mjs';

const text = (source, version = 'RV') =>
    inlineToHtml(source, version, { notes: { fn: [], xr: [] } }).html;

test('word numbers are removed and LV word joiners become underlines', () => {
    assert.equal(
        text('And¦26= god¦27 =he/it¦26_said¦26 of÷my¦9', 'LV'),
        'And_ god _he/it_said of_my',
    );
    assert.equal(text('Mitsrayim¦365125+365126'), 'Mitsrayim');
});

test('added words keep the reason they were added', () => {
    assert.match(text('\\add ≈So¦79\\add*'), /class="a reword".*>So<\/span>/);
    assert.match(text('\\add ?≈So\\add*'), /reword unsure.*less certain/);
    assert.match(text('\\add <him\\add*', 'LV'), /class="a object".*>him</);
    assert.match(
        text('\\wj get \\+add there\\+add* now\\wj*'),
        /^<span class="wj">get <span class="a plain"[^>]*>there<\/span> now<\/span>$/,
    );
});

test('parallelism symbols are shown but the swapped-verse symbol is not', () => {
    assert.match(
        text('≈Be warned'),
        /^<sup class="par"[^>]*>≈<\/sup>Be warned$/,
    );
    assert.equal(text('⇔Each young woman'), 'Each young woman');
});

test('LV words that usually aren’t translated are struck out', () => {
    assert.match(
        text('\\zuntr DOM¦5\\zuntr* the¦6', 'LV'),
        /^<s [^>]*>DOM<\/s> the$/,
    );
});

test('unknown and unclosed markers are errors', () => {
    assert.throws(() => text('a \\zzz b\\zzz*'), /unknown marker/);
    assert.throws(() => text('a \\nd b'), /isn't closed/);
});

test('verses are paired by shared words, then by number', () => {
    const places = new Map([
        [1, [[31, 55, 55]]],
        [2, [[31, 55, 55]]],
        [3, [[32, 1, 1]]],
    ]);
    const lv = { chapter: 32, verse: 1, words: [1, 2, 3] };
    assert.deepEqual(
        matchVerse(lv, places, () => true),
        [31, 55],
    );
    assert.deepEqual(
        matchVerse({ ...lv, words: [] }, places, () => true),
        [32, 1],
    );
});

test('verses with different Hebrew numbers are recognised', () => {
    const lv = { chapter: 32, verse: 2, words: [] };
    assert.equal(sameNumber(lv, [32, 2], 2), true);
    assert.equal(sameNumber(lv, [32, 1], 1), false);
    assert.equal(sameNumber(lv, [32, 1], 3), true); // The range 1-3
    assert.equal(sameNumber(lv, [31, 2], 2), false);
});

test('an LV verse 1 with both the title and verse 1 is recognised', () => {
    const places = new Map([
        [1, [[90, 0, 0]]],
        [2, [[90, 1, 1]]],
    ]);
    const lv = { chapter: 90, verse: 1, words: [1, 2] };
    assert.equal(includesVerse1(lv, [90, 0], places), true);
    assert.equal(includesVerse1({ ...lv, words: [1] }, [90, 0], places), false);
    assert.equal(includesVerse1(lv, [90, 1], places), false);
});

test('links are made relative to the page', () => {
    const url = (address, folder) => relativeUrl(address, folder, () => true);
    assert.equal(url('/Bible/GEN/2/', 'Bible/GEN/1'), '../2/');
    assert.equal(url('/', 'Bible/GEN/1'), '../../../');
    assert.equal(url('/', ''), './');
    assert.equal(url('/Reader', 'About/OET'), '../../Bible/');
    assert.equal(url('/favicon.svg', 'Intro'), '../favicon.svg');
    assert.equal(url('/About/OET#top', 'Intro/Name'), '../../About/OET/#top');
    assert.match(url('/Paratext_backups/A b.zip', ''), /^https:.*A%20b\.zip$/);
    assert.equal(
        relativeUrl('/nowhere/', '', () => false),
        undefined,
    );
});
