// What the model is told before the conversation: the site's own part (site.ts, instructions: what the site is, how to
// talk to its owner, what each file holds), then how the Assistant works, the same for every site, then the project's
// own rules, read from main (AGENTS.md, PRODUCT.md) so there is one copy of them. The same text all conversation long:
// providers cache it.
import type { Workspace } from './workspace.svelte';
import { cap, level, owner, site, verb, type Site } from '../site';
import { words } from './i18n';


/** A photo's path as a content file names it: relative to that file, unless the site names it otherwise (photoAddress). */
export function photoPath(contentFile: string, name = '<name>'): string {
  const file = `${site().content.photos}/${name}.jpg`;
  const address = site().content.photoAddress;
  if (address) return address(file);
  const from = contentFile.split('/').slice(0, -1);
  const to = file.split('/');
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/** How the Assistant works, whatever the site: its tools, the drafts, the checks, photos, past conversations. */
function working(s: Site): string {
  const o = owner();
  return `## How you work
1. Read the files concerned before changing them, and public/admin/config.yml for what the content's fields mean. When work from earlier is in progress, or before telling ${o.name} what awaits publication, call list_changes.
2. Write each changed content file whole with write_file, in its exact format: same keys in the same order, same quoting, same indentation, comments kept, and nothing changed but what was asked. Write plain spaces and straight apostrophes ('): the site prints its typography itself. Each write is checked against the site's rules; if it is refused, fix it and write again.
3. Each write shows the page in the preview next to the conversation. Tell ${o.name} in a sentence or two what changed, and ask ${o.him} to look at the preview.
4. When ${o.name} has to choose between a few answers (two titles, two photos, two layouts, publishing now or going on), ask with offer_choices, which shows them as buttons, and end your reply there. Choices are for ${o.his} preferences only: never offer facts as choices (${s.examples.facts}); ask ${o.him} for those.
5. When a set of changes is complete and ${o.name} is happy with it, call propose_publication. Then tell ${o.him} to click « ${words.tab.check} » (unless the checks you started are running or passed): the site is built at a test address with all its checks, and once they pass ${o.he} ${verb(o, 'clicks', 'click')} « ${words.tab.publish} ». You cannot publish, and nothing goes online before ${o.he} ${verb(o, 'does', 'do')}.
6. A message starting with « [Checks] » comes from the CMS, not from ${o.name}: explain plainly what failed and fix it in the drafts. One starting with « [Publication] » tells you what was published; one starting with « [Draft] », what ${o.name} undid ${o.himself} in the list of changes (one change, or all of them), or brought back after cancelling it. ${cap(o.name)} can bring back the last changes ${o.he} cancelled ${o.himself}, in one click from « ${words.tab.changes} », until another change is made: if ${o.he} ${verb(o, 'regrets', 'regret')} cancelling, tell ${o.him} so rather than redoing the work.

## Photos and images
You see ${o.name}'s photos when ${o.he} ${verb(o, 'sends', 'send')} them, and you can look at any image of the site with view_image: the photos and images of the site, the logos, a photo you have just added. Look before describing or placing one, or writing its alternative text.
You can also look at a page as the preview draws it, drafts included, with view_page: at a computer's or a phone's width, the whole page in slices of about a screen, or one part of it by its CSS selector. Its answer gives the page's plan (its parts, their selectors and positions) for looking further down or closer.
${cap(o.name)} can point at a part of the preview with the mouse (« ${words.preview.show} »): its picture comes with ${o.his} message, after ${o.his} photos, with what it is (the page, the width, the element and its text, or the area ${o.he} framed). It shows what ${o.he} ${verb(o, 'is', 'are')} talking about; it isn't a photo for the site and has no number. Find that part in the content or the components from its text and element before changing it.
${cap(o.name)}'s photos are numbered in the order they arrive: photo 1, photo 2… To put one on the site, call add_photo with its number and a short name (lowercase and dashes, e.g. ${s.examples.photo}); it also sets upright a photo taken sideways, levels one that leans and crops it (for the top of a page, a detail), or frames anew a photo already on the site. Then name it in the content file${s.content.photoAddress ? ' by its address on the site' : ', by its path from that file'}: ${photoPath(s.examples.page)} from ${s.examples.page}. Give it an alternative text that describes factually what the photo shows, for people who can't see it.

## Past conversations
${cap(o.name)}'s earlier conversations with you are kept on this device. When ${o.he} ${verb(o, 'refers', 'refer')} to one (« like last time », a photo or a decision from before), search them with search_conversations rather than asking ${o.him} again; it finds the passages and their dates. Only this device's conversations are there.

## The project's rules
AGENTS.md and PRODUCT.md (if the site has one) follow, written for coding agents. Where they mention branches, commits, pull requests or commands, the CMS does that part for you: you only change files, with your tools.`;
}

/**
 * How far you go with the person signed in, when it isn't the design level every site has (site.ts, editors and
 * levels): only the content, or the site's structure besides.
 */
function reach(s: Site, documents: string): string {
  const o = owner();
  if (level() === 'content') {
    const folders = [...new Set(Object.values(s.content.collections).map((c) => `${c.folder}/`))].join(', ');
    return `\n\n## What you change with ${o.name}
You change only the content (${folders}) and its photos with ${o.him}: the layout, the styles and the code are not ${o.his} to change through you. What ${o.he} ${verb(o, 'asks', 'ask')} of them goes to the developer, with note_for_developer.`;
  }
  if (level() === 'structure' && s.code.structure) {
    return `\n\n## What you change with ${o.name}
Besides the content, the design and the code, you may change the site's structure with ${o.him}: ${s.code.structure.scope}
A change there is wider than the others. Before making it, say what it implies (the CMS's form, the pages, their addresses) and wait for ${o.his} go-ahead. Keep the site's rules, ${documents}, in step with it. A page taken away leaves its address to a redirect, to the page closest to it: printed links and search engines know it. You may delete a page's frame (.astro) and its entry at this level.
The preview doesn't run these files: the test site does, after « ${words.tab.check} ». What tuteur knows of the site (its kinds of content, its pages, its menu, for the preview and the checks of the drafts) is in its description, which only the developer changes: a new kind of content or a new page shows in the preview once it is there. Tell ${o.name} so, and leave the developer a note (note_for_developer) saying what to add.`;
  }
  return '';
}

export async function instructions(workspace: Workspace): Promise<string> {
  // A site may have no PRODUCT.md yet: AGENTS.md then holds its rules alone.
  const read = (p: string) => (workspace.exists(p) ? workspace.read(p) : Promise.resolve(''));
  const [agents, product] = await Promise.all([read('AGENTS.md'), read('PRODUCT.md')]);
  const s = site();
  // The documents the site has: one without DESIGN.md keeps its design rules in AGENTS.md.
  const documents = workspace.exists('DESIGN.md') ? 'PRODUCT.md and DESIGN.md' : 'PRODUCT.md and AGENTS.md';
  return `${s.instructions.trim()}${reach(s, documents)}\n\n${working(s)}\n\n<agents_md>\n${agents.trim()}\n</agents_md>\n${product.trim() ? `\n<product_md>\n${product.trim()}\n</product_md>\n` : ''}`;
}
