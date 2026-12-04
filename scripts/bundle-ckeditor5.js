#!/usr/bin/env node
/**
 * This source code is licensed under the terms of the
 * GNU Affero General Public License found in the LICENSE file in
 * the root directory of this source tree.
 *
 * Copyright (c) 2021-present Kaleidos INC
 */

// The `ckeditor5` package and its dependency tree use current ESM/syntax
// (package.json "exports" maps, class fields, optional chaining, numeric
// separators) that this project's Angular 10 / webpack 4 / TypeScript 3.9
// toolchain can't parse or resolve. Rather than fight that gap feature by
// feature, pre-bundle `ckeditor5` into one flat ES module with esbuild
// (which understands all of that correctly) from the real, auditable npm
// package source. webpack never sees ckeditor5's source: the editor
// component loads this output file at runtime via a plain dynamic
// `import()` with a `webpackIgnore` comment, and the browser's own ESM
// loader runs it directly.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const outdir = path.join(__dirname, '..', 'src', 'assets', 'ckeditor5');
fs.mkdirSync(outdir, { recursive: true });

const bundlePath = path.join(outdir, 'ckeditor5-bundle.js');

esbuild.buildSync({
  entryPoints: [path.join(__dirname, 'ckeditor5-entry.js')],
  bundle: true,
  format: 'esm',
  target: 'es2020',
  outfile: bundlePath,
});

// Security patch: @ckeditor/ckeditor5-paste-from-office's normalizeClipboardData()
// strips HTML comments from pasted content with a single regex pass. A crafted
// nested comment marker (e.g. "<!--<!---->") can leave a stray "<!--" behind,
// and an unterminated one ("<!--" with no closing "-->" anywhere) survives
// untouched either way -- which, inserted into a larger page's HTML, could
// comment out everything that follows it. Replaces it with a loop that removes
// comments until none remain, plus an unconditional removal of any leftover
// literal "<!--", so no input can leave one behind (verified against nested,
// overlapping and unterminated markers). Patches the built output, not
// node_modules, so this reproduces on every build without hand-editing the real
// npm package; applied here rather than upstream because this fork needed it
// fixed now, not on CKEditor5's own release schedule.
{
  let bundleSrc = fs.readFileSync(bundlePath, 'utf8');
  const vulnerable =
    'function normalizeClipboardData(data) {\n' +
    '  return data.replace(/<span(?: class="Apple-converted-space"|)>(\\s+)<\\/span>/g, (fullMatch, spaces) => {\n' +
    '    if (spaces.length == 1)\n' +
    '      return " ";\n' +
    '    return spaces;\n' +
    '  }).replace(/<!--[\\s\\S]*?-->/g, "");\n' +
    '}';
  const fixed =
    'function __stripHtmlCommentsFully(s) {\n' +
    '  var prev;\n' +
    '  do {\n' +
    '    prev = s;\n' +
    '    s = s.replace(/<!--[\\s\\S]*?-->/g, "");\n' +
    '  } while (s !== prev);\n' +
    '  return s.replace(/<!--/g, "");\n' +
    '}\n' +
    'function normalizeClipboardData(data) {\n' +
    '  return __stripHtmlCommentsFully(data.replace(/<span(?: class="Apple-converted-space"|)>(\\s+)<\\/span>/g, (fullMatch, spaces) => {\n' +
    '    if (spaces.length == 1)\n' +
    '      return " ";\n' +
    '    return spaces;\n' +
    '  }));\n' +
    '}';
  if (!bundleSrc.includes(vulnerable)) {
    throw new Error('bundle-ckeditor5: normalizeClipboardData patch target not found; ckeditor5 package may have changed, review the patch');
  }
  bundleSrc = bundleSrc.replace(vulnerable, fixed);
  fs.writeFileSync(bundlePath, bundleSrc);
}

for (const css of ['ckeditor5.css', 'ckeditor5-content.css']) {
  fs.copyFileSync(
    path.join(__dirname, '..', 'node_modules', 'ckeditor5', 'dist', css),
    path.join(outdir, css)
  );
}

// UI translations, loaded at runtime per editor language (html-editor.component.ts).
// Only the real `ckeditor5` package's own translation dictionaries: no vendored build
// from the old taiga-html-editor package.
const translationsSrc = path.join(__dirname, '..', 'node_modules', 'ckeditor5', 'dist', 'translations');
const translationsOut = path.join(outdir, 'translations');
fs.mkdirSync(translationsOut, { recursive: true });
for (const file of fs.readdirSync(translationsSrc)) {
  if (file.endsWith('.js') && !file.endsWith('.umd.js')) {
    fs.copyFileSync(path.join(translationsSrc, file), path.join(translationsOut, file));
  }
}

console.log('bundle-ckeditor5: wrote ckeditor5-bundle.js, CSS and translations to src/assets/ckeditor5/');
