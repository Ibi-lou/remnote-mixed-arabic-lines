// Pure helpers: script detection and CSS generation. No SDK imports, so they are easy to test.

export type Dir = 'rtl' | 'ltr';
export type Mode = 'c' | 'a';

// Arabic, Hebrew, Syriac, Thaana, NKo and the Arabic presentation forms.
const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
// Latin letters (incl. accents) and other common left-to-right scripts.
const LTR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/;

/** Direction of the first strong letter, the same rule the browser uses for `unicode-bidi: plaintext`. */
export function firstStrong(text: string): Dir | undefined {
  for (const ch of text) {
    if (RTL.test(ch)) return 'rtl';
    if (LTR.test(ch)) return 'ltr';
  }
  return undefined;
}

export interface Line {
  id: string;
  dir: Dir;
  heading: boolean;
}

const TEXT = '.rn-editor__rem__body__text';

/** Always on: every line picks its own reading direction. Alignment stays on the document side. */
export const BASE_CSS = `
/* Mixed Arabic Lines: base */
${TEXT}, ${TEXT} > div, .rn-queue-rem ${TEXT}, .rn-question-rem {
  unicode-bidi: plaintext;
}
`;

const sel = (id: string) => `#fast-rem-${id.replace(/[^A-Za-z0-9_-]/g, '')}`;

/**
 * Option C: a line in the other language than its document aligns to its own side and gets a soft
 * background, a bit smaller, like a translation line. Headings only get their own side.
 */
export function buildCss(lines: Iterable<Line>, mode: Mode): string {
  if (mode === 'a') return BASE_CSS;
  const latInRtl: string[] = [];
  const latInRtlHead: string[] = [];
  const arInLtr: string[] = [];
  const arInLtrHead: string[] = [];
  for (const l of lines) {
    if (l.dir === 'ltr') (l.heading ? latInRtlHead : latInRtl).push(`.rtl ${sel(l.id)}`);
    else (l.heading ? arInLtrHead : arInLtr).push(`${sel(l.id)}:not(.rtl *)`);
  }
  const block = `
  border-radius: 6px;
  padding: 1px 8px;
  margin-block: 1px;
  background: color-mix(in srgb, currentColor 7%, transparent);
  font-size: 0.94em;`;
  const out = [BASE_CSS, '/* Mixed Arabic Lines: option C */'];
  if (latInRtl.length) out.push(`${latInRtl.join(',\n')} {\n  direction: ltr;\n  text-align: left;${block}\n  opacity: 0.85;\n}`);
  if (latInRtlHead.length) out.push(`${latInRtlHead.join(',\n')} {\n  direction: ltr;\n  text-align: left;\n}`);
  if (arInLtr.length) out.push(`${arInLtr.join(',\n')} {\n  direction: rtl;\n  text-align: right;${block}\n}`);
  if (arInLtrHead.length) out.push(`${arInLtrHead.join(',\n')} {\n  direction: rtl;\n  text-align: right;\n}`);
  return out.join('\n\n');
}
