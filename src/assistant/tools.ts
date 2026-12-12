// The Assistant's tools: what the model may do, all of it in the browser, on the drafts (workspace.svelte.ts). It reads any
// file of the site; it writes the content, and the design and code within limits (content.ts, rules.ts), each change
// checked before it is kept: the content as the build would, then the page drawn with it; a change of code compiled,
// then every page drawn with it, out of sight (frame/). It looks at the site's images, and at a page as the preview
// draws it; it adds the photos the owner gives it, set upright, levelled and cropped if need be; it shows a page in the
// preview; it asks the owner to choose, with buttons; it searches the owner's past conversations on this device; it
// proposes the publication, which the owner alone starts. What it says of the site (its examples, the owner's name, its
// kinds of entry) comes from the site's description (site.ts).
import { z } from 'astro/zod';
import type { Draft, Workspace } from './workspace.svelte';
import type { ToolCall, ToolDefinition, Attachment } from './providers/common';
import { inLanguage, isContent, editable, normalize, photosFolder, problems, typeOf, pagelessOf } from './content';
import { codeProblems, codeKindOf, offered, structureDrafted, tailwindProblems, themeColours } from './rules';
import { MAX_LEVEL, base64, forModel, frame, split } from './photos';
import type { Capture, ForcedState, Violation } from './frame/messages';
import { WHITE, cssColor, colorsOf, write, hex, reportFailure } from './colors';
import { ForgeError, forgeName, type Note, type PastPublication } from './forge';
import type { CheckItem, Step } from './publication.svelte';
import { chunkMissing } from './version.svelte';
import { MAX_WIDTH, make } from './images';
import { words } from './i18n';
import { photoPath } from './instructions';
import { cap, level, verb, collectionOf, collectionOfType, languageName, mainLanguage, owner, site, type Collection, type Level, type Owner, type Site } from '../site';

export interface Proposal {
  /** English, imperative, for the commit (AGENTS.md). */
  title: string;
  /** English: why the change was made, for the commit. */
  why: string;
  /** In the owner's language: the pull request and the tab show it. */
  summary: string;
}

export interface Context {
  workspace: Workspace;
  /** The owner's photos, ready for the site (photos.ts), numbered from 1 in the order they came. */
  attachments: Blob[];
  show(path: string): void;
  propose(p: Proposal): void;
  /**
   * Draws, with the drafts, the page of a content file, or every page for a change of code, as the preview does: what
   * went wrong, or null.
   */
  tryOut(path: string): Promise<string | null>;
  /** Searches the past conversations kept on the device (memory.ts). */
  search(query: string): Promise<string>;
  /**
   * Shows the owner a question with its answers as buttons; their click comes back as their next message, and the model's reply
   * ends with the tools of this round. False if the reply has already asked one.
   */
  ask(question: string, options: string[]): boolean;
  /** A picture of the page of a content file as the preview draws it, at a width, in slices (session.svelte.ts). */
  look(path: string, width: number, selector: string, state: ForcedState, from: number): Promise<Capture>;
  /** The accessibility rules the page of a content file breaks, at a width, as the tests check (session.svelte.ts). */
  audit(path: string, width: number): Promise<Violation[]>;
  /** The notes for the developer still open, and a new one, signed with the model and the date (session.svelte.ts). */
  notes(): Promise<Note[]>;
  note(title: string, body: string): Promise<Note>;
  /** The checks of « Check », started by the model: whether they were, and what it is told (session.svelte.ts). */
  check(title: string): Promise<{ started: boolean; text: string }>;
  /** Where the work stands, besides the drafts (session.svelte.ts). */
  progress(): Promise<Progress>;
}

export interface Progress {
  /** The publication under way, once « Check » has opened its pull request. */
  publication: { step: Step; number: number; checks: CheckItem[]; preview: string } | null;
  /** The drafts the owner cancelled, which they can bring back as long as no other change is made. */
  cancelled: { when: string; files: string[] } | null;
  /** The Assistant's latest publications on the forge, newest first; null when it couldn't be asked. */
  history: PastPublication[] | null;
}

/** A publication's step, as the model is told it (list_changes). */
const STEPS: Record<Step, string> = {
  draft: `the drafts changed after « ${words.tab.check} »: it must be clicked again`,
  sending: 'being sent for checking',
  checking: 'checks running',
  get ready() {
    return `checks passed: ${owner().name} can click « ${words.tab.publish} »`;
  },
  failed: 'checks failed',
  publishing: 'being published',
  published: 'published',
};
const PAST: Record<PastPublication['state'], string> = { open: 'open since', published: 'published on', closed: 'closed without publishing on' };

/** What the tool returns to the model, and the line the owner sees in the conversation, if any. */
export interface Result {
  content: string;
  error: boolean;
  action?: string;
  /** The file that line is about, when the tool names one: the owner can open its page from there. */
  path?: string;
  /** What the model is shown along with `content` (view_image). */
  images?: Attachment[];
  /** Actions of a kind done in a row show as one line: `template` with each `detail` in place of {} (Assistant.svelte). */
  series?: Series;
}

export interface Series {
  template: string;
  detail: string;
}

const MAX_READ = 200_000;

/** The kinds of entry with a page of their own, by name: the menu's, whose code files (home.ts, home.css) take the page's name. */
const pageTypes = () => site().pages.menu.filter((m): m is string => typeof m === 'string');

/** A file as the owner would name it, in the CMS's language: the site names its own (site.ts, label), tuteur the rest. */
export function label(path: string): string {
  const s = typeOf(path);
  return s && s.lang !== mainLanguage() ? words.files.inLanguage(labelOf(path), s.lang) : labelOf(path);
}

function labelOf(path: string): string {
  const own = site().content.label?.(path);
  if (own) return own;
  const w = words.files;
  const s = typeOf(path);
  if (s) {
    if (!collectionOfType(s.type).collection.files) return w.entry(s.slug);
    return s.type === site().pages.home ? w.home : w.page(site().pages.name(s.type));
  }
  const pageless = pagelessOf(path);
  if (pageless) return w.entry(pageless.slug);
  if (path.startsWith(`${photosFolder()}/`)) return w.photo(path.slice(photosFolder().length + 1));
  if (/\.(jpe?g|png|webp|gif|avif|svg|ico)$/i.test(path)) return w.image(path.slice(path.lastIndexOf('/') + 1));
  const code = codeKindOf(path);
  if (code) {
    const name = path.slice(path.lastIndexOf('/') + 1).replace(/(\.svelte)?\.(svelte|ts|css|astro)$/, '');
    return w[code](pageTypes().includes(name) ? site().pages.name(name) : name);
  }
  return path;
}

/** A kind of entry, as the model is told of it: its noun (site.ts), with « a » or « an ». */
const aNoun = (c: Collection, name: string) => {
  const noun = c.noun ?? name;
  return `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;
};
const plural = (c: Collection, name: string) => c.plural ?? `${c.noun ?? name}s`;
/** The kinds of entry the Assistant may delete (site.ts, deletable): « a class or a teacher ». */
function deletables(): string {
  const l = Object.entries(site().content.collections)
    .filter(([, c]) => c.deletable)
    .map(([name, c]) => aNoun(c, name));
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} or ${l.at(-1)}` : (l[0] ?? '');
}
/** The kinds of entry without a page of their own (site.ts, referencedBy), as the model is told of them. */
const pagelessKinds = () =>
  Object.entries(site().content.collections)
    .filter(([, c]) => c.page === false && c.referencedBy)
    .map(([name, c]) => `${aNoun(c, name)} entry`);

/** The tools' inputs, their examples taken from the site: made again only when the site or the person changes. */
function inputsOf(s: Site) {
  const o = owner();
  const lang = languageName(s.languages[0]);
  const path = z.string().describe(`Path from the root of the repository, e.g. ${s.examples.content}.`);
  const crop = (of: string) =>
    z
      .strictObject({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
      .describe(`The part kept, in per cent of ${of}: its top left corner (x, y), its width and its height. 0, 0, 100, 100 for the whole image.`);

  return {
  list_files: z.strictObject({
    folder: z.string().describe('Folder from the root of the repository, e.g. src/content; "/" for the whole repository.'),
  }),
  read_file: z.strictObject({ path }),
  view_image: z.strictObject({ path }),
  image_colors: z.strictObject({
    path,
    points: z
      .array(z.strictObject({ x: z.number(), y: z.number() }))
      .describe("Points to read the colour at, in per cent of the image's width (x) and height (y): 50, 50 for the centre. Empty for its main colours only."),
  }),
  make_image: z.strictObject({
    source: z.string().describe(`An image of the site, e.g. ${s.examples.image}.`),
    destination: z.string().describe(`${s.content.images}/<name>.webp (or .jpg, .png): lowercase letters, digits and hyphens.`),
    crop: crop('the source'),
    rotation: z.number().describe('Clockwise rotation: 0, 90, 180 or 270.'),
    mirror: z.enum(['', 'horizontal', 'vertical']).describe('Flip the image (after the rotation), or empty.'),
    seamless: z
      .enum(['', 'horizontal', 'vertical', 'both'])
      .describe('For a background repeated without a seam: across, down, or both, as join says. Empty otherwise.'),
    join: z
      .enum(['mirror', 'fade'])
      .describe(
        "How the part joins itself when seamless: mirror, followed by its mirror image (the image doubles in that direction), for an abstract ground (marble, paper, sky); fade, its last quarter faded over its first (the image is a quarter shorter in that direction), for a drawing, which keeps its direction where a mirror would make a kaleidoscope of it.",
      ),
    brightness: z.number().describe('In per cent, 100 to change nothing.'),
    contrast: z.number().describe('In per cent, 100 to change nothing.'),
    saturation: z.number().describe('In per cent, 100 to change nothing, 0 for grey.'),
    widths: z
      .array(z.number())
      .describe('One to three widths in pixels, the largest first: the first writes the destination, the others <name>-<width>.<ext> next to it (e.g. 2400 then 1600 for phones).'),
  }),
  contrast: z.strictObject({
    pairs: z
      .array(
        z.strictObject({
          text: z.string().describe('The colour of the text (or element), in CSS: #7a6a12, rgb(…), rgba(…), a name; not a variable.'),
          background: z.string().describe('The colour behind it, in CSS.'),
        }),
      )
      .describe('The colours to measure, one pair per text and its background.'),
  }),
  write_file: z.strictObject({
    path,
    content: z.string().describe('The whole file, in the exact format of the files next to it.'),
  }),
  edit_file: z.strictObject({
    path,
    old_text: z.string().describe('The passage to replace, copied exactly from the file (spaces and line breaks included), found only once in it.'),
    new_text: z.string().describe('The passage that replaces it.'),
  }),
  delete_file: z.strictObject({ path }),
  list_changes: z.strictObject({}),
  add_photo: z.strictObject({
    attachment: z.number().describe(`The number of ${o.name}'s photo in the conversation (1 for the first); 0 to start from a photo of the site (source).`),
    source: z.string().describe(`With attachment 0, a photo of the site to frame anew: ${s.content.photos}/<name>.jpg. Empty otherwise.`),
    name: z.string().describe(`The file name without extension: lowercase letters, digits and hyphens, e.g. ${s.examples.photo}.`),
    rotation: z
      .number()
      .describe(
        `Clockwise, in degrees: 90, 180 or 270 to set upright a photo taken sideways or upside down; a few degrees more or less, up to ${MAX_LEVEL} either way, to level a horizon or a wall that leans (e.g. -2.5, or 92 for both), the photo then cropped to its largest part without empty corners. 0 to leave it as it is.`,
      ),
    crop: crop('the photo once turned and levelled'),
  }),
  show_page: z.strictObject({ path }),
  view_page: z.strictObject({
    path: z.string().describe(`The page's content file, e.g. ${s.examples.page} or ${s.examples.entry}.`),
    width: z
      .number()
      .describe('The screen width in pixels, from 320 to 1600: 1280 for a computer, 390 for a phone; another to see the page on either side of a breakpoint of the styles (e.g. 860 and 861).'),
    selector: z
      .string()
      .describe('A CSS selector to see only a part of the page, e.g. footer or main > section:nth-of-type(2); empty for the whole page.'),
    state: z
      .enum(['', 'hover', 'focus'])
      .describe('The part chosen (selector) under the mouse (hover) or reached with the Tab key (focus); empty for the page as it is.'),
    from: z.number().describe('Where to start, in pixels from the top of the page (or of the part): 0 for the top, or where the previous answer says the rest starts.'),
  }),
  check_page: z.strictObject({
    path: z.string().describe(`The page's content file, e.g. ${s.examples.entry}.`),
  }),
  offer_choices: z.strictObject({
    question: z.string().describe(`The question, in one sentence, in ${lang}.`),
    options: z.array(z.string()).describe(`2 to 4 answers, a few words each, in ${lang}.`),
  }),
  search_conversations: z.strictObject({
    query: z.string().describe(`A few words to search for, in ${lang}; empty for the list of the conversations.`),
  }),
  note_for_developer: z.strictObject({
    title: z.string().describe(`In English, imperative, under 72 characters: what is needed, e.g. "${s.examples.note}".`),
    body: z
      .string()
      .describe(`In English, Markdown: what ${o.name} asked or what stood in your way, why it matters, what you tried, the files concerned. Nothing private: only facts the site shows.`),
  }),
  run_checks: z.strictObject({
    title: z.string().describe(`In English, imperative, under 72 characters: what the change does, e.g. "${s.examples.change}". Used when propose_publication has not named it.`),
  }),
  propose_publication: z.strictObject({
    title: z.string().describe('In English, imperative, under 72 characters, e.g. "Update the home page title".'),
    why: z.string().describe('In English, one or two sentences: why the change was made.'),
    summary: z.string().describe(`In ${lang}, for ${o.name}: what changes on the site, in a few lines, without jargon.`),
  }),
  } satisfies Record<string, z.ZodObject>;
}
type Inputs = ReturnType<typeof inputsOf>;
type Name = keyof Inputs;
let made: { site: Site; owner: Owner; level: Level; inputs: Inputs } | null = null;
const inputs = (): Inputs => {
  const s = site();
  if (made?.site !== s || made.owner !== owner() || made.level !== level()) made = { site: s, owner: owner(), level: level(), inputs: inputsOf(s) };
  return made.inputs;
};

/** What each tool is for, as the model reads it, with the site's own notes (site.ts, tools) after tuteur's. */
function descriptions(s: Site): Record<Name, string> {
  const o = owner();
  const d: Record<Name, string> = {
    list_files: 'Lists the files of a folder of the repository, drafts included, with their size.',
    read_file:
      "Reads a text file of the repository as it is in the draft (or on the site if it hasn't changed). Every file can be read; list_files says which can be changed. An image is looked at with view_image.",
    view_image: `Shows an image of the repository as it is in the draft: an image of the site, a logo, or a photo of ${o.name}'s already added. A large one is scaled down.`,
    image_colors: `Reads the colours of an image of the repository: its main colours, with the share of the image each covers and its contrast on white and with the site's ink (${s.ink}), and the colour at chosen points. To match a page to a photo, say.`,
    make_image: `Makes an image for the site from one of its own: cropped, rotated, flipped, lightened or desaturated, made seamless for a repeated background, then written at one or more widths in ${s.content.images}/, in the draft. Returns the image made, to look at before using it. An enlarged part has no more detail than the source: it gets blurry.`,
    contrast:
      "Measures the contrast of text (or element) colours on their background, as the site's checks do (WCAG 2, axe's formula): at least 4.5:1 for body text, 3:1 for large text (24 px, or 18.5 px bold) and interface elements. To choose a readable colour before writing it in a stylesheet.",
    write_file:
      'Writes a whole file in the draft: the content, or the layout and code allowed (components, styles, page logic, words, .astro files). It is checked, then tried: the content\'s page, or every page for code. Refused, it isn\'t kept, and the answer says why.',
    edit_file:
      'Replaces a passage of a file, with the same checks as write_file: to change a few lines of a long file (a component, a stylesheet). The passage must be copied exactly and appear only once.',
    delete_file: `Deletes in the draft ${deletables() ? `${deletables()}, or ` : ''}a code file no longer used. Takes back what was made in the draft and is no longer used: ${[...pagelessKinds(), 'an image made by make_image', 'a photo added by add_photo'].join(', ')}. Those already on the site stay.${level() === 'structure' ? ' At your level, also a page: its frame (.astro) and its entries; then write the redirect from its address.' : ''}`,
    list_changes: `Says where the work stands: the files of the draft that differ from the live site, the publication under way (« ${words.tab.check} », its checks, its test address), the changes ${o.name} cancelled and can bring back, and what became of the Assistant's latest publications (published, still open, or closed without publishing). At the start of a conversation over earlier work, and before telling ${o.name} what awaits publication.`,
    add_photo: `Adds a photo of ${o.name}'s to the site, or a new framing of one of the site's, as ${s.content.photos}/<name>.jpg, resized and without its metadata: turned upright, levelled and cropped if need be (for the top of a page, a portrait, a detail). A turned or cropped photo comes back to you: look at it before using it, and call again with the same name to frame it otherwise. Then name it in a content file, with an alternative text.`,
    show_page: 'Shows the page of a content file in the preview.',
    view_page: `Looks at the page of a content file as the preview draws it, with the drafts (content, layout and code), at the width of a computer, of a phone or another: to judge a change of layout, or to see what ${o.name} is talking about. Returns pictures about a screen high, four at most, then where they stop and the page's plan (its parts, their selector, their position): the rest is looked at with from, a part closer with selector, under the mouse or reached with the keyboard with state. What is fixed on the screen (a bar on phones, say) is shown once, at the end of the page. It is a copy drawn in the browser: a detail may differ from the site, and changes to .astro files don't show in it.`,
    check_page:
      `Checks the accessibility of the page of a content file as the preview draws it, drafts included, on a computer and on a phone, with axe, as the tests of « ${words.tab.check} » do: what they would refuse (serious problems: contrast, alternative texts, names of links and buttons…), with the elements concerned, then the minor remarks. To do after a change of layout or colours, before proposing the publication. The .astro files (the document's title and language) aren't checked here.`,
    offer_choices: `Asks ${o.name} a question with 2 to 4 answers as buttons, when ${o.he} ${verb(o, 'has', 'have')} to choose: between two titles, two photos, two layouts, publishing now or going on. ${cap(o.he)} ${verb(o, 'clicks', 'click')}, or ${verb(o, 'writes', 'write')} something else; ${o.his} answer comes as ${o.his} next message. Your reply stops with this call: say before it what ${o.he} ${verb(o, 'needs', 'need')} to know to choose, and ask one question per reply only. Never for facts only ${o.name} knows (${s.examples.facts}): ask ${o.him} for them without suggesting values.`,
    search_conversations: `Searches ${o.name}'s past conversations with the Assistant, kept on this device: what was asked, said or decided. Useful when ${o.name} refers to them (« like last time », « the photo from last week »). Returns the passages found, with their date.`,
    note_for_developer: `Writes a note for the site's developer, opened on ${s.forge.kind === 'gitlab' ? 'GitLab' : 'GitHub'} (an issue labelled assistant): a request of ${o.name}'s that only the developer can do (a new field, the CMS, the server), or what you lacked to do well (a tool, a rule too narrow, a misleading preview). The answer gives the notes still open: don't write two for the same thing. Two notes per reply at most.`,
    run_checks: `Starts the site's full checks on the drafts, like ${o.name}'s « ${words.tab.check} » button: the build, the types, and the tests of every page on a computer and a phone (accessibility included), at a test address, in 3 to 5 minutes. Only when the drafts change the layout or the code (.astro pages are drawn only there), once the work is done and looked at with view_page. A failure comes back to you with its report, to fix. Three times at most before ${o.name} writes. Nothing is published: ${o.name} publishes ${o.himself}.`,
    propose_publication: `Proposes to publish the drafts, once ${o.name} agrees: ${o.name} then clicks « ${words.tab.check} » ${o.himself} (unless the checks have already started or passed), then « ${words.tab.publish} ».`,
  };
  for (const [name, note] of Object.entries(s.tools?.notes ?? {})) {
    if (name in d && note) d[name as Name] += ` ${note}`;
  }
  return d;
}

/** The tools, as both providers take them: JSON Schema, without the $schema line. */
export function definitions(): ToolDefinition[] {
  const s = site();
  const d = descriptions(s);
  return (Object.keys(inputs()) as Name[]).filter(offered).map((name) => {
    const { $schema: _, ...parameters } = z.toJSONSchema(inputs()[name]) as Record<string, unknown>;
    // OpenAI's strict mode wants the list of required parameters, even an empty one (list_changes).
    return { name, description: d[name], parameters: { required: [], ...parameters } };
  });
}

const ko = (content: string, action?: string): Result => ({ content, error: true, action });
const OUT_OF_SCOPE = words.actions.outOfScope;
/** Why a file can't be changed, and what can, at the level of the person signed in (site.ts, code). */
function refusal(f: string): string {
  const s = site();
  if (level() === 'content') {
    const folders = [...new Set(Object.values(s.content.collections).map((c) => `${c.folder}/`))].join(', ');
    return `${f} can't be changed: with ${owner().name}, you change only the content (${folders}) and its photos. The layout and the code are for someone at the design level, or the developer (note_for_developer).`;
  }
  // The structure's scope is a list, as the instructions give it after a colon.
  const structure = level() === 'structure' && s.code.structure ? ` At your level, also: ${s.code.structure.scope}` : '';
  return `${f} can't be changed from the Assistant. ${s.code.scope}${structure}`;
}
const TO_FIX = words.actions.toFix;

/** Runs one tool call. Never throws: a failure goes back to the model, which can try otherwise. */
export async function execute(call: ToolCall, c: Context): Promise<Result> {
  const schema = offered(call.name) ? inputs()[call.name as Name] : undefined;
  if (!schema) return ko(`Unknown tool: ${call.name}.`);
  // The input may be cut short or malformed (it streams as the model writes it): checked before anything runs.
  const v = schema.safeParse(call.entry);
  if (!v.success) return ko(`Invalid input: ${v.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  try {
    const r = await tools[call.name as Name](v.data as never, c);
    const path = (v.data as { path?: unknown }).path;
    return r.action && typeof path === 'string' ? { ...r, path: normalize(path) } : r;
  } catch (e) {
    // The tab's code gone after an update: the turn stops, and the owner is asked to reload the page (conversation.svelte.ts).
    if (chunkMissing(e)) throw e;
    return ko(e instanceof Error ? e.message : String(e));
  }
}

/** A draft as it was before a change that is refused. */
function putBack(c: Context, f: string, before: Draft | undefined) {
  if (before) c.workspace.drafts.set(f, before);
  else c.workspace.drafts.delete(f);
}

/**
 * Keeps a file in the drafts if it passes: its own checks, then the pages drawn with it, out of sight (Context.essayer).
 * Otherwise it is undone, and the model gets the reasons.
 */
async function register(f: string, text: string, c: Context): Promise<Result> {
  if (!editable(f)) return ko(refusal(f), OUT_OF_SCOPE);
  const content = isContent(f);
  const faults = content
    ? problems(f, text, (p) => c.workspace.exists(p), { schema: !structureDrafted(c.workspace) })
    : codeProblems(f, text, c.workspace.exists(f) ? await c.workspace.read(f) : '');
  const tailwind = site().design?.tailwind;
  if (tailwind && !content && /\.(svelte|astro|tsx?|jsx?|html)$/.test(f) && c.workspace.exists(tailwind)) {
    faults.push(...tailwindProblems(text, themeColours(await c.workspace.read(tailwind))));
  }
  // A file rewritten whole may come back cut short (« the rest unchanged »): a design or code file losing most of its
  // text is taken for that.
  const old_text = !content && c.workspace.exists(f) ? await c.workspace.read(f) : '';
  if (old_text.length > 1500 && text.length < old_text.length * 0.4) {
    faults.push(`The file would go from ${old_text.length} to ${text.length} characters: write it whole, or change only the passage concerned with edit_file.`);
  }
  if (faults.length) return ko(`Refused, nothing saved:\n- ${faults.join('\n- ')}`, TO_FIX);
  const before = c.workspace.drafts.get(f);
  c.workspace.write(f, text);
  // An entry without a page of its own (a layout named by others) is tried with the entries that name it, when they do.
  const pageless = pagelessOf(f);
  const breakdown = pageless ? null : await c.tryOut(f);
  if (breakdown) {
    putBack(c, f, before);
    const where = content ? "the page doesn't build with this file" : 'with this change, some pages no longer display';
    return ko(`Refused, nothing saved: ${where}.\n${breakdown}`, TO_FIX);
  }
  if (typeOf(f)) c.show(f);
  const said = pageless
    ? savedPageless(pageless)
    : content
    ? 'Saved in the draft; the preview shows the page.'
    : f.endsWith('.astro')
      ? `Saved in the draft. The preview doesn't show .astro files (the document's head, how the pages are put together): the test site will show them after « ${words.tab.check} ».`
      : codeKindOf(f) === 'structure'
      ? `Saved in the draft. The preview doesn't run the site's structure (its schemas, its form, its routes): the test site will, after « ${words.tab.check} », and its checks will say what doesn't hold.`
      : 'Saved in the draft: every page of the site displays with this change, and the preview shows it.';
  return { content: said + inStep(c, f), error: false, action: words.actions.write(label(f)) };
}

/** What the model is told once an entry without a page is saved: which entries may name it, and how. */
function savedPageless(p: NonNullable<ReturnType<typeof pagelessOf>>): string {
  const { collections } = site().content;
  const own = collections[p.collection];
  const by = collections[p.by.collection];
  return `Saved in the draft: ${aNoun(by, p.by.collection)} can take this ${own.noun ?? p.collection} (${p.by.field}: ${p.slug})${own.whenAdded ? `, ${own.whenAdded}` : ''}.`;
}

/**
 * For a content file in the main language: where its versions in the other languages are, to keep them in step
 * (instructions, « The English site »).
 */
function inStep(c: Context, f: string): string {
  const s = typeOf(f);
  if (!s || s.lang !== mainLanguage() || !collectionOf(f)?.collection.i18n) return '';
  return site()
    .languages.slice(1)
    .map((lang) => {
      const other = inLanguage(f, lang);
      const name = languageName(lang);
      return c.workspace.exists(other)
        ? ` Its ${name} version is ${other}: make the same change there, translated, unless it has no words or values the ${name} shows.`
        : ` It has no ${name} version yet (${other}): write one, or the ${name} site leaves it out.`;
    })
    .join('');
}

const tools: { [N in Name]: (entry: z.output<Inputs[N]>, c: Context) => Promise<Result> } = {
  async list_files({ folder }, c) {
    const d = folder.trim() === '/' ? '' : normalize(folder);
    const files = c.workspace.listFiles(d);
    if (!files.length) return ko(`No files under ${folder}.`);
    const lines = files.slice(0, 400).map((f) => {
      const kb = Math.max(1, Math.round(c.workspace.size(f) / 1024));
      return `${f} (${kb} kB${c.workspace.drafts.has(f) ? ', draft' : ''}${editable(f) ? '' : ', read only'})`;
    });
    if (files.length > 400) lines.push(`… and ${files.length - 400} more: name a narrower folder.`);
    return { content: lines.join('\n'), error: false };
  },

  async read_file({ path }, c) {
    const f = normalize(path);
    if (!c.workspace.exists(f)) return ko(`${f} doesn't exist.`);
    if (c.workspace.isImage(f)) return ko(`${f} is an image (${Math.round(c.workspace.size(f) / 1024)} kB): look at it with view_image.`);
    if (c.workspace.size(f) > MAX_READ) return ko(`${f} is too large to be read whole.`);
    return { content: await c.workspace.read(f), error: false, action: words.actions.read(label(f)) };
  },

  async view_image({ path }, c) {
    const f = normalize(path);
    if (!c.workspace.exists(f)) return ko(`${f} doesn't exist.`);
    if (!c.workspace.isImage(f)) return ko(`${f} isn't an image: read it with read_file.`);
    const view = await forModel(await c.workspace.image(f));
    return {
      content: `The image ${f}, as it is in the draft.`,
      error: false,
      images: [{ type: 'image/jpeg', base64: await base64(view) }],
      action: words.actions.view(label(f)),
    };
  },

  async image_colors({ path, points }, c) {
    const f = normalize(path);
    if (!c.workspace.exists(f)) return ko(`${f} doesn't exist.`);
    if (!c.workspace.isImage(f)) return ko(`${f} isn't an image.`);
    if (points.length > 20) return ko('Twenty points at most.');
    if (points.some((p) => !(p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100))) return ko('Points are given in per cent: x and y from 0 to 100.');
    const action = words.actions.colors(label(f));
    let r: Awaited<ReturnType<typeof colorsOf>>;
    try {
      r = await colorsOf(await c.workspace.image(f), points);
    } catch (e) {
      return ko(`Unreadable image: ${e instanceof Error ? e.message : String(e)}`, action);
    }
    const ink = cssColor(site().ink) ?? [0, 0, 0];
    const measures = (x: [number, number, number]) => `${write(reportFailure(x, WHITE))} on white, ${write(reportFailure(x, ink))} with the ink`;
    const lines = [
      `The image ${f}, ${r.width} × ${r.height} pixels, as it is in the draft.`,
      `Main colours (share of the image; contrast on white and with the ink ${site().ink}):`,
      ...r.tints.filter((t) => t.part >= 0.005).map((t) => `- ${hex(t.rgb)}: ${Math.round(t.part * 100) || '<1'}%; ${measures(t.rgb)}`),
      ...(points.length ? ['At the points asked for:', ...points.map((p, i) => `- (${p.x}%, ${p.y}%): ${hex(r.points[i])}; ${measures(r.points[i])}`)] : []),
    ];
    return { content: lines.join('\n'), error: false, action };
  },

  async make_image({ source, destination, crop, rotation, mirror, seamless, join, brightness, contrast, saturation, widths }, c) {
    const src = normalize(source);
    const dest = normalize(destination);
    if (!c.workspace.exists(src)) return ko(`${src} doesn't exist.`);
    if (!c.workspace.isImage(src)) return ko(`${src} isn't an image.`);
    const folder = site().content.images;
    const m = dest.startsWith(`${folder}/`) ? dest.slice(folder.length + 1).match(/^([a-z0-9]+(?:-[a-z0-9]+)*)\.(webp|jpg|png)$/) : null;
    if (!m) return ko(`Destination refused: ${folder}/<name>.webp, .jpg or .png, in lowercase letters, digits and hyphens.`);
    const { x, y, width, height } = crop;
    if (![x, y, width, height].every((v) => v >= 0 && v <= 100) || width <= 0 || height <= 0 || x + width > 100.01 || y + height > 100.01) {
      return ko('Crop refused: in per cent of the source, x + width and y + height up to 100.');
    }
    if (![0, 90, 180, 270].includes(rotation)) return ko('Rotation refused: 0, 90, 180 or 270.');
    if (![brightness, contrast, saturation].every((v) => v >= 0 && v <= 300)) return ko('Settings refused: from 0 to 300%, 100 to change nothing.');
    const l = widths.map(Math.round);
    if (!l.length || l.length > 3 || l.some((v) => !(v >= 16 && v <= MAX_WIDTH)) || new Set(l).size < l.length) {
      return ko(`Widths refused: one to three different widths, from 16 to ${MAX_WIDTH} pixels.`);
    }
    const [, name, ext] = m;
    const paths = l.map((v, i) => (i ? `${folder}/${name}-${v}.${ext}` : dest));
    // A new name for a new image, as for photos: a file of the site keeps its name for what it is.
    const taken = paths.find((p) => c.workspace.shaOnMain(p));
    if (taken) return ko(`${taken} already exists on the site: choose another name.`);
    const action = words.actions.make(label(dest), label(src));
    let r: Awaited<ReturnType<typeof make>>;
    try {
      r = await make(await c.workspace.image(src), {
        crop,
        rotation: rotation as 0 | 90 | 180 | 270,
        mirror,
        seamless,
        join,
        brightness,
        contrast,
        saturation,
        widths: l,
        format: ext === 'jpg' ? 'image/jpeg' : `image/${ext}` as 'image/webp' | 'image/png',
      });
    } catch (e) {
      if (chunkMissing(e)) throw e;
      return ko(`Couldn't make the image: ${e instanceof Error ? e.message : String(e)}`, action);
    }
    const heavy = r.files.find((f) => f.image.size > 1_500_000);
    if (heavy) return ko(`Image too heavy (${Math.round(heavy.image.size / 1000)} kB at ${heavy.width} pixels): a smaller width, or JPEG.`, action);
    r.files.forEach((f, i) => c.workspace.addImage(paths[i], f.image));
    const kb = (o: number) => `${Math.round(o / 1000)} kB`;
    const lines = [
      'Made in the draft:',
      ...r.files.map((f, i) => `- ${paths[i]}: ${f.width} × ${f.height} pixels, ${kb(f.image.size)}${f.image.size > 600_000 ? ', heavy for a page background' : ''}`),
      `From ${src} (${r.source.width} × ${r.source.height} pixels${r.source.vector ? ', a drawing' : ''}), a part of ${r.part.width} × ${r.part.height} pixels${
        r.enlargement > 1.05 ? `, enlarged ${r.enlargement.toFixed(1)} times for the largest width${r.enlargement > 1.5 ? ': it will be blurry' : ''}` : ''
      }.`,
      site().tools?.madeImage?.(paths[0]) ?? `From a stylesheet, its path is relative to the stylesheet's folder: ${paths[0]} from the repository root.`,
      'Here is the image made (the largest).',
    ];
    return {
      content: lines.join('\n'),
      error: false,
      action,
      images: [{ type: 'image/jpeg', base64: await base64(await forModel(r.files[0].image)) }],
    };
  },

  async contrast({ pairs }) {
    if (!pairs.length) return ko('Give at least one pair of colours.');
    if (pairs.length > 30) return ko('Thirty pairs at most.');
    const lines = pairs.map(({ text, background }) => {
      // The ground over white, as a page's is; the text over the ground.
      const f = cssColor(background);
      const t = f && cssColor(text, f);
      if (!f || !t) {
        const faulty = !f ? background : text;
        return `- "${text}" on "${background}": "${faulty}" isn't a CSS colour${/var\(/i.test(faulty) ? ' (give the value of the variable, read in the stylesheet)' : ''}.`;
      }
      const r = reportFailure(t, f);
      const yes = (threshold: number) => (r >= threshold ? 'yes' : 'no');
      return `- ${text.trim()} on ${background.trim()}: ${write(r)}. Body text (4.5:1): ${yes(4.5)}; large text and interface elements (3:1): ${yes(3)}.`;
    });
    return { content: lines.join('\n'), error: false, action: words.actions.contrast };
  },

  async write_file({ path, content }, c) {
    return register(normalize(path), content, c);
  },

  async edit_file({ path, old_text, new_text }, c) {
    const f = normalize(path);
    if (!editable(f)) return ko(refusal(f), OUT_OF_SCOPE);
    if (!c.workspace.exists(f)) return ko(`${f} doesn't exist: create it with write_file.`);
    if (!old_text) return ko('The passage to replace is empty.');
    const text = await c.workspace.read(f);
    const n = text.split(old_text).length - 1;
    if (!n) return ko(`Passage not found in ${f}: copy it exactly as read_file gives it, spaces and line breaks included.`);
    if (n > 1) return ko(`This passage appears ${n} times in ${f}: add the lines around it, so that it appears only once.`);
    return register(f, text.split(old_text).join(new_text), c);
  },

  async delete_file({ path }, c) {
    const f = normalize(path);
    // An image made or added in the drafts (make_image, add_photo), not on the site: taken back, unless a draft still
    // names it. The site's own images stay.
    const drawn = f.startsWith(`${site().content.images}/`) || f.startsWith(`${photosFolder()}/`);
    if (drawn && c.workspace.drafts.get(f)?.image && !c.workspace.shaOnMain(f)) {
      const name = f.slice(f.lastIndexOf('/') + 1);
      const who = [...c.workspace.drafts].find(([, b]) => !b.deleted && b.text?.includes(name))?.[0];
      if (who) return ko(`${who} still names ${name}: change it first.`);
      c.workspace.drafts.delete(f);
      return { content: `${f} taken out of the draft.`, error: false, action: words.actions.takeOut(label(f)) };
    }
    if (!editable(f)) return ko(refusal(f), OUT_OF_SCOPE);
    const content = typeOf(f)?.type;
    const code = codeKindOf(f);
    const pageless = pagelessOf(f);
    if (pageless) {
      // An entry without a page made in this draft, not yet on the site, can be taken back (to give it another name, say),
      // unless an entry of the draft names it. One of the site stays: the entries naming it, or their history, may rely on it.
      const { collections } = site().content;
      const own = collections[pageless.collection];
      const noun = own.noun ?? pageless.collection;
      const { collection: by, field } = pageless.by;
      if (c.workspace.shaOnMain(f)) {
        return ko(`${cap(aNoun(own, pageless.collection))} of the site can't be deleted from the Assistant: ${plural(collections[by], by)}, or their history, may rely on it.`);
      }
      if (!c.workspace.exists(f)) return ko(`${f} doesn't exist.`);
      const taking = new RegExp(`^${field}:\\s*(['"]?)${pageless.slug}\\1\\s*$`, 'm');
      const who = [...c.workspace.drafts].find(([p, b]) => typeOf(p)?.type === by && !b.deleted && taking.test(b.text ?? ''))?.[0];
      if (who) return ko(`${who} takes this ${noun} (${field}: ${pageless.slug}): give it another one first.`);
      c.workspace.drafts.delete(f);
      return { content: `${f} taken out of the draft.`, error: false, action: words.actions.takeOut(label(f)) };
    }
    // At the structure level, a page goes with its entry, and any entry may: the model adds the redirect (instructions).
    const wide = level() === 'structure';
    if (content && !wide && !collectionOfType(content).collection.deletable) {
      return ko(deletables() ? `Of the content, only ${deletables()} can be deleted.` : 'No content can be deleted from the Assistant.');
    }
    if (f === 'AGENTS.md' || f === 'PRODUCT.md') return ko(`${f} is part of your instructions: it can be changed, not deleted.`);
    if (code === 'template' && !wide) return ko("An .astro file is a page of the site, or their common frame: it can't be deleted from the Assistant.");
    if (!c.workspace.exists(f)) return ko(`${f} doesn't exist.`);
    const before = c.workspace.drafts.get(f);
    c.workspace.deleteFile(f);
    // A module still imported somewhere breaks the pages: tried like any change of code.
    const breakdown = code && code !== 'template' && code !== 'structure' ? await c.tryOut(f) : null;
    if (breakdown) {
      putBack(c, f, before);
      return ko(`Refused, nothing deleted: the pages no longer display without this file.\n${breakdown}`, TO_FIX);
    }
    return { content: 'Deleted in the draft.', error: false, action: words.actions.delete(label(f)) };
  },

  async list_changes(_, c) {
    const lines: string[] = [];
    const changes = await c.workspace.changes();
    if (!changes.length) lines.push('The draft is the live site: no changes in progress.');
    else lines.push('The draft, against the live site:', ...changes.map((x) => `- ${x.kind}: ${x.path} (${label(x.path)})`));
    const p = await c.progress();
    if (p.publication) {
      const { step, number, checks, preview } = p.publication;
      lines.push('', `Publication under way, pull request #${number}: ${STEPS[step]}`);
      for (const x of checks) lines.push(`- ${x.name}: ${x.state}`);
      if (preview) lines.push(`Test address: ${preview}`);
    } else if (changes.length) {
      lines.push('', `Not sent for checking yet: « ${words.tab.check} » does it.`);
    }
    if (p.cancelled) {
      lines.push('', `${cap(owner().name)} cancelled changes on ${p.cancelled.when.slice(0, 16).replace('T', ' ')} UTC: ${p.cancelled.files.join(', ')}. ${cap(owner().he)} can bring them back in one click (« ${words.tab.reinstate} », in « ${words.tab.changes} ») as long as no other change is made.`);
    }
    lines.push('');
    if (!p.history) lines.push(`The Assistant's earlier publications couldn't be read from ${forgeName()}.`);
    else if (!p.history.length) lines.push('No publication by the Assistant yet.');
    else {
      lines.push("The Assistant's latest publications, newest first:");
      for (const x of p.history) lines.push(`- #${x.number} "${x.title}": ${PAST[x.state]} ${x.when.slice(0, 10)}`);
    }
    return { content: lines.join('\n'), error: false };
  },

  async add_photo({ attachment, source, name, rotation, crop }, c) {
    let from: Blob;
    if (attachment === 0) {
      const s = normalize(source);
      if (!s.startsWith(`${photosFolder()}/`) || !c.workspace.isImage(s)) return ko(`With attachment 0, source is a photo of the site: ${photosFolder()}/<name>.jpg.`);
      if (!c.workspace.exists(s)) return ko(`${s} doesn't exist.`);
      from = await c.workspace.image(s);
    } else if (!Number.isInteger(attachment) || attachment < 1 || attachment > c.attachments.length) {
      return ko(c.attachments.length ? `No photo ${attachment}: there are ${c.attachments.length} in the conversation.` : `${cap(owner().name)} hasn't attached any photo.`);
    } else from = c.attachments[attachment - 1];
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 60) return ko(`Name refused: lowercase letters, digits and hyphens, e.g. ${site().examples.photo}.`);
    const f = `${photosFolder()}/${name}.jpg`;
    if (c.workspace.shaOnMain(f)) return ko(`A photo ${name}.jpg already exists on the site: choose another name.`);
    if (!Number.isFinite(rotation) || Math.abs(split(rotation).level) > MAX_LEVEL) {
      return ko(`Rotation refused: 0, 90, 180 or 270, and up to ${MAX_LEVEL} degrees more or less to level the photo (e.g. -2.5, 92).`);
    }
    const { x, y, width, height } = crop;
    if (![x, y, width, height].every((v) => v >= 0 && v <= 100) || width <= 0 || height <= 0 || x + width > 100.01 || y + height > 100.01) {
      return ko('Crop refused: in per cent of the photo, x + width and y + height up to 100.');
    }
    const where = site().content.photoAddress
      ? `A content file names it by its address on the site: ${photoPath(site().examples.page, name)}.`
      : `A content file names it by its path from that file: ${photoPath(site().examples.page, name)} from ${site().examples.page}.`;
    // The owner's photo as it came is already ready for the site (photos.ts): it is kept as it is, not compressed again.
    if (attachment && rotation === 0 && x === 0 && y === 0 && width === 100 && height === 100) {
      c.workspace.addImage(f, from);
      return { content: `Photo saved in the draft: ${f}. ${where}`, error: false, action: words.actions.add(label(f)) };
    }
    const action = words.actions.add(label(f));
    let r: Awaited<ReturnType<typeof frame>>;
    try {
      r = await frame(from, { rotation, crop });
    } catch (e) {
      if (chunkMissing(e)) throw e;
      return ko(`Couldn't frame the photo: ${e instanceof Error ? e.message : String(e)}`, action);
    }
    c.workspace.addImage(f, r.image);
    const soft = r.width < 1200 ? ' Narrower than 1200 pixels: it gets soft shown across a computer screen.' : '';
    return {
      content: `Photo saved in the draft: ${f}, ${r.width} × ${r.height} pixels.${soft} ${where} Here it is: if the framing is off, call add_photo again with the same name.`,
      error: false,
      action,
      images: [{ type: 'image/jpeg', base64: await base64(await forModel(r.image)) }],
    };
  },

  async view_page({ path, width, selector, state, from }, c) {
    const f = normalize(path);
    if (!typeOf(f)) return ko(`${f} has no page: give a file of src/content/.`);
    if (!c.workspace.exists(f)) return ko(`${f} doesn't exist.`);
    const l = Math.round(Number(width));
    if (!(l >= 320 && l <= 1600)) return ko('Width refused: from 320 to 1600 pixels (1280 for a computer, 390 for a phone).');
    const zone = selector.trim();
    if (state && !zone) return ko('Give the part (selector) to see under the mouse or reached with the keyboard.');
    const action = words.actions.look(label(f), l);
    let v: Capture;
    try {
      v = await c.look(f, l, zone, state, Math.max(0, Math.round(Number(from) || 0)));
    } catch (e) {
      return ko(`Couldn't see the page: ${e instanceof Error ? e.message : String(e)}`, action);
    }
    const comment = state === 'hover' ? ', under the mouse, with what is around it' : state === 'focus' ? ', reached with the keyboard, with what is around it' : '';
    const part = zone ? `, the part "${zone}"${comment}` : '';
    const lines = [
      `${f}, drawn with the drafts at ${v.width} pixels wide${part}: ${v.images.length} image${v.images.length > 1 ? 's' : ''}, from ${v.start} to ${v.end} px of ${v.height} px high.`,
      v.end < v.height ? `The rest: from = ${v.end}.` : '',
      v.plan.length ? `Plan (selector: top–bottom, in px from the top of the page):\n- ${v.plan.join('\n- ')}` : '',
    ];
    return {
      content: lines.filter(Boolean).join('\n'),
      error: false,
      images: await Promise.all(v.images.map(async (i) => ({ type: 'image/jpeg', base64: await base64(i) }))),
      action,
    };
  },

  async show_page({ path }, c) {
    const f = normalize(path);
    if (!typeOf(f)) return ko(`${f} has no page: give a file of src/content/.`);
    if (!c.workspace.exists(f)) return ko(`${f} doesn't exist.`);
    c.show(f);
    return { content: 'The preview shows the page.', error: false };
  },

  async check_page({ path }, c) {
    const f = normalize(path);
    if (!typeOf(f)) return ko(`${f} has no page: give a file of src/content/.`);
    if (!c.workspace.exists(f)) return ko(`${f} doesn't exist.`);
    const action = words.actions.audit(label(f));
    const parts: string[] = [];
    let serious = 0;
    for (const [width, screen] of [[1280, 'on a computer'], [390, 'on a phone']] as const) {
      let violationList: Violation[];
      try {
        violationList = await c.audit(f, width);
      } catch (e) {
        return ko(`Couldn't check ${screen}: ${e instanceof Error ? e.message : String(e)}`, action);
      }
      // What the tests refuse (tests/pages.spec.ts), then the rest, named only.
      const refused = violationList.filter((i) => i.severity === 'serious' || i.severity === 'critical');
      const others = violationList.filter((i) => !refused.includes(i));
      serious += refused.length;
      parts.push(
        [
          `${screen[0].toUpperCase()}${screen.slice(1)} (${width} pixels): ${refused.length ? `${refused.length} problem${refused.length > 1 ? 's' : ''} the tests would refuse.` : 'nothing the tests would refuse.'}`,
          ...refused.map((i) =>
            [
              `- ${i.rule} (${i.severity}): ${i.help}, ${i.count} element${i.count > 1 ? 's' : ''}${i.count > i.elements.length ? `, among them` : ''}:`,
              ...i.elements.map((e) => `  - ${e.target}: ${e.summary}`),
            ].join('\n'),
          ),
          others.length ? `Minor remarks: ${others.map((i) => `${i.rule} (${i.severity}, ${i.count})`).join(', ')}.` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      );
    }
    const head = `${f}, drawn with the drafts and checked by axe as in the site's tests.`;
    return { content: [head, ...parts].join('\n\n'), error: false, action: serious ? words.actions.toCorrect(action, serious) : action };
  },

  async offer_choices({ question, options }, c) {
    const q = question.trim();
    const o = options.map((x) => x.trim()).filter(Boolean);
    if (!q) return ko('The question is empty.');
    if (o.length < 2 || o.length > 4 || new Set(o).size !== o.length) return ko('Give 2 to 4 answers, all different.');
    if (o.some((x) => x.length > 80)) return ko('Answers too long: a few words each, the details in the question.');
    if (!c.ask(q, o)) return ko(`A question is already asked in this reply: wait for ${owner().name}'s answer.`);
    return {
      content: `Question shown to ${owner().name}, its answers as buttons. Your reply stopped there: ${owner().his} choice, or what ${owner().he} wrote instead, follows.`,
      error: false,
    };
  },

  async search_conversations({ query }, c) {
    const q = query.trim().replace(/\s+/g, ' ');
    const content = await c.search(query);
    if (!q) return { content, error: false, action: words.actions.conversations };
    const template = words.actions.search;
    const detail = words.actions.searched(q);
    return { content, error: false, action: template.replace('{}', detail), series: { template, detail } };
  },

  async note_for_developer({ title, body }, c) {
    const t = title.trim().replace(/\s+/g, ' ');
    const b = body.trim();
    if (!t || !b) return ko('Give a title and the text of the note.');
    if (t.length > 100) return ko('Title too long: under 72 characters, the details in the text.');
    const action = words.actions.note(t);
    try {
      const openOnes = await c.notes();
      const same = openOnes.find((n) => n.title.trim().toLowerCase() === t.toLowerCase());
      if (same) return ko(`Already noted: #${same.number} "${same.title}" (${same.link}).`);
      const n = await c.note(t, b);
      const others = openOnes.length ? `\nNotes still open:\n${openOnes.map((o) => `- #${o.number} "${o.title}"`).join('\n')}` : '';
      return { content: `Note opened for the developer: #${n.number}, ${n.link}. Tell ${owner().name} in one sentence.${others}`, error: false, action };
    } catch (e) {
      if (e instanceof ForgeError && e.status === 403 && e.permanent) {
        return ko(
          `${cap(owner().name)}'s ${forgeName()} token doesn't allow opening notes (${forgeName() === 'GitHub' ? 'Issues: read and write' : 'the api scope'}). Tell ${owner().him} the developer has to add this permission, and give ${owner().him} the text of the note to pass on.`,
          action,
        );
      }
      return ko(`Couldn't open the note: ${e instanceof Error ? e.message : String(e)}`, action);
    }
  },

  async run_checks({ title }, c) {
    const r = await c.check(title);
    return r.started ? { content: r.text, error: false, action: words.actions.checks } : ko(r.text);
  },

  async propose_publication(p, c) {
    if (!c.workspace.drafts.size) return ko('No changes in the draft.');
    c.propose(p);
    return {
      content: `Proposal saved: ${owner().name} can click « ${words.tab.check} », then, once the checks have passed, « ${words.tab.publish} ».`,
      error: false,
      action: words.actions.propose,
    };
  },
};
