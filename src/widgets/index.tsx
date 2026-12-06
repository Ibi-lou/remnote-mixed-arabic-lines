import { AppEvents, declareIndexPlugin, type ReactRNPlugin, type PluginRem as Rem } from '@remnote/plugin-sdk';
import { buildCss, buildQueueCss, firstStrong, type Line, type Mode, type QueueCard } from '../lib/richting';

const LISTENER = 'regel-richting';
const CSS_ID = 'regel-richting';
const SETTING_MODE = 'mode';
const MAX_PER_SCAN = 6000; // rems per open document, keeps huge folders cheap
const MAX_KNOWN = 25000; // lines kept in memory over a session

const known = new Map<string, Line>();
let interval: ReturnType<typeof setInterval> | undefined;
const timers: Record<string, ReturnType<typeof setTimeout> | undefined> = {};
let lastCss = '';
let queueCard: (QueueCard & { remId: string }) | undefined;
let queueInterval: ReturnType<typeof setInterval> | undefined;

async function lineOf(plugin: ReactRNPlugin, rem: Rem): Promise<Line | undefined> {
  const front = rem.text?.length ? await plugin.richText.toString(rem.text) : '';
  const back = rem.backText?.length ? await plugin.richText.toString(rem.backText) : '';
  const dir = firstStrong(front) ?? firstStrong(back);
  if (!dir) return undefined;
  let heading = false;
  try {
    heading = !!(await rem.getFontSize());
  } catch {
    /* older SDK: no headings info */
  }
  return { id: rem._id, dir, heading, parentId: rem.parent };
}

async function remember(plugin: ReactRNPlugin, rems: Rem[]) {
  const lines = await Promise.all(rems.map((r) => lineOf(plugin, r).catch(() => undefined)));
  for (const l of lines) if (l) known.set(l.id, l);
  if (known.size > MAX_KNOWN) {
    const drop = known.size - MAX_KNOWN;
    let i = 0;
    for (const k of known.keys()) {
      if (i++ >= drop) break;
      known.delete(k);
    }
  }
}

/** Breadth-first walk under a rem, bounded so a big folder never stalls RemNote. */
async function walk(root: Rem): Promise<Rem[]> {
  const out: Rem[] = [root];
  let level: Rem[] = [root];
  while (level.length && out.length < MAX_PER_SCAN) {
    const kids = (await Promise.all(level.map((r) => r.getChildrenRem().catch(() => [] as Rem[])))).flat();
    const room = MAX_PER_SCAN - out.length;
    level = kids.slice(0, room);
    out.push(...level);
  }
  return out;
}

async function scanOpen(plugin: ReactRNPlugin) {
  const ids = await plugin.window.getOpenPaneRemIds();
  for (const id of ids) {
    const rem = await plugin.rem.findOne(id);
    if (rem) await remember(plugin, await walk(rem));
  }
}

async function textDir(plugin: ReactRNPlugin, rem: Rem) {
  const front = rem.text?.length ? await plugin.richText.toString(rem.text) : '';
  return firstStrong(front);
}

async function scanQueueCard(plugin: ReactRNPlugin) {
  const card = await plugin.queue.getCurrentCard().catch(() => undefined);
  const rem = card ? await card.getRem() : undefined;
  if (!rem) {
    queueCard = undefined;
    return;
  }
  if (queueCard && queueCard.remId === rem._id) return; // same card, nothing new
  const kids = await rem.getChildrenRem().catch(() => [] as Rem[]);
  // The queue shows the parents above the question as context.
  const parents: Rem[] = [];
  let p = await rem.getParentRem();
  for (let i = 0; p && i < 8; i++) {
    parents.push(p);
    p = await p.getParentRem();
  }
  await remember(plugin, [rem, ...kids, ...parents]);

  // Card side = language of the card's document title (nearest document above the card).
  let docDir: Line['dir'] | undefined;
  for (const r of [rem, ...parents]) {
    if (await r.isDocument().catch(() => false)) {
      docDir = await textDir(plugin, r);
      if (docDir) break;
    }
  }
  const chainRems = [rem, ...parents];
  docDir ??= known.get(chainRems[chainRems.length - 1]._id)?.dir ?? known.get(rem._id)?.dir ?? 'rtl';
  queueCard = {
    remId: rem._id,
    docDir,
    chain: chainRems.map((r) => known.get(r._id)),
    lines: kids.map((r) => known.get(r._id)).filter((l): l is Line => !!l),
  };
  console.info('[Mixed Arabic Lines] queue card', rem._id, docDir, queueCard.chain.map((l) => l?.dir));
}

async function apply(plugin: ReactRNPlugin) {
  const mode = ((await plugin.settings.getSetting<string>(SETTING_MODE)) || 'c') as Mode;
  const css = buildCss(known.values(), mode) + '\n\n' + buildQueueCss(queueCard, mode);
  if (css === lastCss) return;
  lastCss = css;
  await plugin.app.registerCSS(CSS_ID, css);
}

// Recently touched lines. RemNote hands a new or just-edited line's text to plugins with a small
// delay, so these are checked a few times in a row instead of once.
const recent: string[] = []; // rem ids; Rem objects are snapshots, so always fetch fresh
const RETRY_MS = [0, 250, 700, 1500, 3000];
let retryTimers: ReturnType<typeof setTimeout>[] = [];

/** The focused line, its siblings (new lines after Enter) and the lines you touched recently. */
async function scanRecent(plugin: ReactRNPlugin) {
  const focused = await plugin.focus.getFocusedRem();
  if (focused && !recent.includes(focused._id)) {
    recent.unshift(focused._id);
    recent.length = Math.min(recent.length, 6);
  }
  const rems: Rem[] = [];
  for (const id of recent) {
    const r = await plugin.rem.findOne(id);
    if (r) rems.push(r);
  }
  if (focused?.parent) {
    const parent = await plugin.rem.findOne(focused.parent);
    if (parent) rems.push(parent, ...(await parent.getChildrenRem().catch(() => [] as Rem[])).slice(0, 200));
  }
  if (rems.length) await remember(plugin, rems);
  await apply(plugin);
}

function scanRecentSoon(plugin: ReactRNPlugin) {
  retryTimers.forEach(clearTimeout);
  retryTimers = RETRY_MS.map((ms) =>
    setTimeout(() => void scanRecent(plugin).catch((e) => console.error('[Mixed Arabic Lines]', e)), ms)
  );
}

// One timer per kind, so frequent edits never starve the document scan.
function soon(plugin: ReactRNPlugin, what: 'open' | 'queue' | 'css', ms: number) {
  const t = timers[what];
  if (t) clearTimeout(t);
  timers[what] = setTimeout(async () => {
    try {
      if (what === 'open') await scanOpen(plugin);
      if (what === 'queue') await scanQueueCard(plugin);
      await apply(plugin);
    } catch (e) {
      console.error('[Mixed Arabic Lines]', e);
    }
  }, ms);
}

async function onActivate(plugin: ReactRNPlugin) {
  await plugin.settings.registerDropdownSetting({
    id: SETTING_MODE,
    title: 'Style for lines in the other language',
    description:
      'Soft background: lines in the other language than the document align to their own side, with a soft background. Clean: every line starts against the bullet.',
    defaultValue: 'c',
    options: [
      { key: 'c', label: 'Soft background (recommended)', value: 'c' },
      { key: 'a', label: 'Clean, against the bullet', value: 'a' },
    ],
  });

  // Base CSS right away, so even unscanned lines read in the right direction.
  await apply(plugin);

  plugin.event.addListener(AppEvents.URLChange, LISTENER, () => soon(plugin, 'open', 150));
  plugin.event.addListener(AppEvents.GlobalOpenRem, LISTENER, () => soon(plugin, 'open', 150));
  plugin.event.addListener(AppEvents.FocusedPaneChange, LISTENER, () => soon(plugin, 'open', 150));
  plugin.event.addListener(AppEvents.GlobalRemChanged, LISTENER, () => soon(plugin, 'open', 1200));
  // New or edited line: only the line you type in, quickly.
  plugin.event.addListener(AppEvents.EditorTextEdited, LISTENER, () => scanRecentSoon(plugin));
  plugin.event.addListener(AppEvents.FocusedRemChange, LISTENER, () => scanRecentSoon(plugin));
  plugin.event.addListener(AppEvents.QueueLoadCard, LISTENER, () => soon(plugin, 'queue', 0));
  plugin.event.addListener(AppEvents.QueueEnter, LISTENER, () => soon(plugin, 'queue', 0));
  plugin.event.addListener(AppEvents.QueueExit, LISTENER, () => {
    queueCard = undefined;
    soon(plugin, 'css', 0);
  });
  plugin.event.addListener(AppEvents.SettingChanged, LISTENER, () => soon(plugin, 'css', 0));

  soon(plugin, 'open', 300);
  // Safety net while editing: cheap, only the focused line and its siblings.
  interval = setInterval(() => void scanRecent(plugin).catch(() => undefined), 2000);
  // The queue does not always announce its first card (e.g. after a reload), so also look every second.
  queueInterval = setInterval(
    () =>
      void scanQueueCard(plugin)
        .then(() => apply(plugin))
        .catch((e) => console.error('[Mixed Arabic Lines]', e)),
    1000
  );
}

async function onDeactivate(plugin: ReactRNPlugin) {
  for (const t of Object.values(timers)) if (t) clearTimeout(t);
  retryTimers.forEach(clearTimeout);
  if (interval) clearInterval(interval);
  if (queueInterval) clearInterval(queueInterval);
  await plugin.app.registerCSS(CSS_ID, '');
}

declareIndexPlugin(onActivate, onDeactivate);
