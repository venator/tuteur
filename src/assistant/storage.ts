// What the Assistant keeps in this browser, by name, so that erase.ts can forget all of it. Nothing of it leaves the
// device (memory.ts). The names start with the site's id (site.ts): never change it, or each device forgets them.
import { site } from '../site';

/**
 * IndexedDB: the work in progress and the past conversations of one person (memory.ts). The first to open the Assistant
 * in this browser keeps the site's own store, which held everyone's before tuteur 0.0.1; anyone else signed in here
 * has theirs, named after their login.
 */
export const database = (login = '') => (login ? `${site().id}-assistant.${login.toLowerCase()}` : `${site().id}-assistant`);

/** localStorage: the share of the width the conversation takes, the preview having the rest (Assistant.svelte). */
export const splitKey = () => `${site().id}.assistant.part`;

/**
 * sessionStorage: the text of the message someone was writing, put there as the page goes (session.svelte.ts), in case
 * the device's store, which keeps the whole message with its images, isn't written in time. One for each login, which
 * waits in the tab for its person; before tuteur 0.0.1, one for everyone (no login).
 */
export const pendingMessage = (login = '') => `${site().id}-assistant.message${login ? `.${login.toLowerCase()}` : ''}`;

/** The Web Lock the first CMS tab of this browser holds, the only one that keeps the work (session.svelte.ts). */
export const lockName = () => `${site().id}-assistant`;

/** The class of the dot on Sveltia's « Assistant » button (mark.svelte.ts). */
export const dotClass = () => `${site().id}-dot`;
