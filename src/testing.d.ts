// The types of testing.js, tuteur's helpers for a site's own tests of its CMS and « Assistant ».
import type { Page } from '@playwright/test';
import type { ForgeOf } from './relay';
/** Every file under a folder, by its path from the repository root. */
export declare function listFiles(folder: string): string[];
/**
 * Opens the CMS (/admin/) on Sveltia's test backend, filled with the files of `folders`: no forge, nothing saved. The
 * browser's locale decides Sveltia's language: the buttons named here are French (`test.use({ locale: 'fr-FR' })`).
 */
export declare function openCms(page: Page, folders?: string[]): Promise<void>;
/**
 * The site's forge, answering what the « Assistant » tab reads as it starts (main's files, past publications, notes)
 * from the repository's files on disk. Anything else is a 404 the test sees in the tab. Returns the requests made.
 */
export declare function fakeForge(page: Page, forge: ForgeOf, files: string[]): Promise<string[]>;
/**
 * The relay, replaced by a model whose replies the test gives, one per request, as streams (sseAnthropic), and the role
 * of the person signed in. Returns the requests' bodies.
 */
export declare function fakeModel(page: Page, replies: string[], role?: 'write' | 'maintain'): Promise<any[]>;
/** Signs in to the forge, as far as the « Assistant » tab is concerned, and opens it. */
export declare function openAssistant(page: Page, me?: {
    login: string;
    name: string;
}): Promise<void>;
/** Sends a message to the Assistant. */
export declare function send(page: Page, text: string): Promise<void>;
/** The Assistant's preview frame. */
export declare const assistantPreview: (page: Page) => import("@playwright/test").FrameLocator;
export type Block = {
    text: string;
} | {
    tool: string;
    id: string;
    entry: unknown;
};
/** A model's reply in the Messages API's streaming format: text, or a tool call. */
export declare function sseAnthropic(blocks: Block[]): string;
