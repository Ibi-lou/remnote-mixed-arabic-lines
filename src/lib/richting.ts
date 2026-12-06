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
  parentId?: string | null;
  inHeadingBlock?: boolean;
}

const TEXT = '.rn-editor__rem__body__text';

/** Always on: every line picks its own reading direction. Alignment stays on the document side. */
export const BASE_CSS = `
/* Mixed Arabic Lines: base */
${TEXT}, ${TEXT} > div {
  unicode-bidi: plaintext;
}
`;

// Only inside a document page. The queue and card previews have their own layout (and can carry an
// .rtl class for a Dutch card), so there only the base rule applies.
const DOC_RTL = '.rn-document.document--rtl';
const DOC_LTR = '.rn-document.document--ltr';
const esc = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, '');
// The rem container keeps data-rem-id while RemNote swaps the text for an editor on hover.
const rem = (id: string) => `[data-rem-id="${esc(id)}"]`;
// Descendant, not child: on hover RemNote wraps the text in an extra div. Child rems sit outside the container.
const text = (r: string) => `${r} ${TEXT}`;
const num = (r: string) => `${r} ${TEXT} > .rn-list-number-wrapper`;
const content = (r: string) => `${r} ${TEXT} > :last-child`;

/**
 * Option C: a line in the other language than its document aligns to its own side and gets a soft
 * background, a bit smaller, like a translation line. Headings only get their own side.
 * The list number and bullet stay on the document side.
 */
export function buildCss(lines: Iterable<Line>, mode: Mode): string {
  // 'heading' below means: align to its own side, no background.
  if (mode === 'a') return BASE_CSS;
  const latInRtl: string[] = [];
  const latInRtlHead: string[] = [];
  const arInLtr: string[] = [];
  const arInLtrHead: string[] = [];
  const all = [...lines];
  const byId = new Map(all.map((l) => [l.id, l]));
  for (let l of all) {
    // Under a heading in this same language (e.g. Arabic under an Arabic heading) the whole block is
    // that language: only align, a stack of backgrounds would hide the hierarchy. Under a normal
    // line the background stays, so the rule is easy to predict.
    const parent = l.parentId ? byId.get(l.parentId) : undefined;
    const inBlock = !!parent && parent.dir === l.dir && (parent.heading || !!parent.inHeadingBlock);
    l.inHeadingBlock = inBlock;
    if (inBlock) l = { ...l, heading: true };
    if (l.dir === 'ltr') (l.heading ? latInRtlHead : latInRtl).push(`${DOC_RTL} ${rem(l.id)}`);
    else (l.heading ? arInLtrHead : arInLtr).push(`${DOC_LTR} ${rem(l.id)}`);
  }
  const block = `
  border-radius: 6px;
  padding: 1px 8px;
  background: color-mix(in srgb, currentColor 7%, transparent);
  font-size: 0.94em;`;
  const out = [BASE_CSS, '/* Mixed Arabic Lines: option C */'];
  const rule = (sels: string[], body: string) => {
    if (sels.length) out.push(`${sels.join(',\n')} {${body}\n}`);
  };
  // RemNote sets an inline direction per rem from its content, which flips the list number to the
  // other side. Keep the container and the number on the document side.
  const rtlLines = [...latInRtl, ...latInRtlHead];
  const ltrLines = [...arInLtr, ...arInLtrHead];
  rule([...rtlLines.map(text), ...rtlLines.map(num)], '\n  direction: rtl !important;');
  rule([...ltrLines.map(text), ...ltrLines.map(num)], '\n  direction: ltr !important;');
  rule(latInRtl.map(content), `\n  direction: ltr;\n  text-align: left;${block}\n  opacity: 0.85;`);
  rule(latInRtlHead.map(content), '\n  direction: ltr;\n  text-align: left;');
  rule(arInLtr.map(content), `\n  direction: rtl;\n  text-align: right;${block}`);
  rule(arInLtrHead.map(content), '\n  direction: rtl;\n  text-align: right;');
  return out.join('\n\n');
}

// ---------------------------------------------------------------------------------------------
// Flashcard queue. The card layout has no document class, so the plugin decides the card side
// itself: the language of the card's document title. Only the current card gets rules.

const Q = '.beautiful-queue-card-content';
const QQ = Q + Q; // higher specificity than a Custom CSS rule on the same element

/**
 * The context lines above the question are nested `.indented-rem` blocks without rem ids. Level 0 is
 * the question itself (`.rn-question-rem`), level 1 its parent, and so on outwards.
 */
const level = (k: number) =>
  k === 0
    ? `${Q} .indented-rem.rn-question-rem > .rn-queue-rem`
    : `${Q} .indented-rem:has(${Array(k).fill('> .indented-rem').join(' ')}.rn-question-rem) > .rn-queue-rem`;

/** RemNote's own left-to-right layout, for when Custom CSS turned every card right-to-left. */
const QUEUE_LTR = `
${QQ} { direction: ltr !important; }
${QQ} .rn-rem-bullet { left: -14.5px !important; right: auto !important; }
${QQ} .extra-card-detail__item { margin-left: 16px !important; margin-right: 0 !important; }
${QQ} .queue-beautiful-descriptor-connector { left: -16px !important; right: auto !important; }
${QQ} .queue-beautiful-descriptor-connector-dot { left: 1.5px !important; right: auto !important; }`;

const QUEUE_RTL = `
${QQ} { direction: rtl !important; }`;

const BLOCK = `
  border-radius: 6px;
  padding: 1px 8px;
  background: color-mix(in srgb, currentColor 7%, transparent);
  font-size: 0.94em;`;

export interface QueueCard {
  docDir: Dir;
  /** The question and its parents, inner to outer, as shown above the answer. */
  chain: (Line | undefined)[];
  /** Lines with a rem id in the card (the answer list). */
  lines: Line[];
}

export function buildQueueCss(card: QueueCard | undefined, mode: Mode): string {
  if (!card) return '';
  const { docDir } = card;
  const out = ['/* Mixed Arabic Lines: flashcard queue */', docDir === 'ltr' ? QUEUE_LTR : QUEUE_RTL];
  if (mode === 'a') return out.join('\n');
  const other: Dir = docDir === 'rtl' ? 'ltr' : 'rtl';
  const ownSide = other === 'ltr' ? 'left' : 'right';
  const docSide = docDir === 'rtl' ? 'right' : 'left';

  // Context lines: own side, the bullet stays on the card side.
  card.chain.forEach((l, k) => {
    if (!l || l.dir !== other) return;
    const r = level(k);
    out.push(`${r} { display: block; position: relative; text-align: ${ownSide}; }`);
    out.push(`${r} > .rn-bullet-container { position: absolute; ${docSide}: 0; top: 0.75em; }`);
    out.push(
      `${r} > :not(.rn-bullet-container) .RichTextViewer { direction: ${other}; display: inline-block; max-width: 100%; box-sizing: border-box;${
        l.heading ? '' : BLOCK + '\n  opacity: 0.85;'
      } }`
    );
  });

  // Answer lines carry their rem id, like in a document.
  const byId = new Map(card.lines.map((l) => [l.id, l]));
  const tint: string[] = [];
  const align: string[] = [];
  for (const l of card.lines) {
    if (l.dir !== other) continue;
    const parent = l.parentId ? byId.get(l.parentId) : undefined;
    const r = `${Q} ${rem(l.id)}`;
    (l.heading || (parent && parent.dir === l.dir && parent.heading) ? align : tint).push(r);
  }
  const all = [...tint, ...align];
  if (all.length) {
    out.push(`${[...all.map(text), ...all.map(num)].join(',\n')} {\n  direction: ${docDir} !important;\n}`);
    out.push(`${all.map(content).join(',\n')} {\n  direction: ${other};\n  text-align: ${ownSide};\n}`);
  }
  if (tint.length) out.push(`${tint.map(content).join(',\n')} {${BLOCK}${other === 'ltr' ? '\n  opacity: 0.85;' : ''}\n}`);
  return out.join('\n');
}
