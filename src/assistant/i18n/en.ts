/**
 * What the owner reads in the CMS « Assistant » tab, in English: the tab itself, the names of the changes, what the
 * Assistant did, the messages of the publication and the failures. The same keys as every language's file (index.ts).
 *
 * What the model reads is English, in the code (instructions.ts, tools.ts). The site's own words are in its src/i18n/,
 * which the model may change; these, not. The owner's name comes from the site's description (site.ts).
 */
import { owner } from '../../site';
import type { AssistantWords } from './fr';

/** A change of the drafts (workspace.svelte.ts), as the list of changes and the pull request name it. */
const kinds = { added: 'added', modified: 'modified', deleted: 'deleted' };

const plural = (n: number, one: string, many = `${one}s`) => (n > 1 ? many : one);

export const en: AssistantWords = {
  /** For dates and times: « 8 December 2026 at 14:05 ». */
  locale: 'en-GB',

  /** The tab while its code loads, in Sveltia's page (register.ts). */
  loading: 'Loading the Assistant…',
  loadFailed: (e: string) => `The Assistant couldn't load: reload the page. (${e})`,
  /** The tab's button in Sveltia's menu, with a dot (mark.svelte.ts). */
  mark: { working: 'Assistant, at work', unread: 'Assistant, something new to read' },

  /** A file of the site as the owner would name it (tools.ts, label()). */
  files: {
    /** An entry the site doesn't name itself (site.ts, label). */
    entry: (slug: string) => `the entry “${slug}”`,
    home: 'the home page',
    page: (name: string) => `the page “${name}”`,
    photo: (name: string) => `the photo “${name}”`,
    image: (name: string) => `the image “${name}”`,
    component: (name: string) => `the layout (${name})`,
    style: (name: string) => `the styles (${name})`,
    logic: (name: string) => `the pages' code (${name})`,
    words: (name: string) => `the interface's words (${name})`,
    template: (name: string) => `the pages' structure (${name})`,
    structure: (name: string) => `the site's structure (${name})`,
    /** A content file of the site in another language. */
    inLanguage: (what: string, lang: string) => `${what}, in ${new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? lang}`,
  },
  kinds,

  /** What the Assistant did, one line each in the conversation (tools.ts). */
  actions: {
    read: (file: string) => `Reads ${file}`,
    view: (file: string) => `Looks at ${file}`,
    colors: (file: string) => `Notes the colours of ${file}`,
    make: (made: string, from: string) => `Makes ${made} from ${from}`,
    contrast: 'Measures the contrast of the colours',
    write: (file: string) => `Changes ${file}`,
    takeOut: (file: string) => `Takes out ${file}`,
    delete: (file: string) => `Deletes ${file}`,
    add: (file: string) => `Adds ${file}`,
    look: (file: string, width: number) =>
      `Looks at ${file} ${width === 1280 ? 'on a computer' : width === 390 ? 'on a phone' : `at ${width} pixels wide`}`,
    audit: (file: string) => `Checks the accessibility of ${file}`,
    toCorrect: (action: string, n: number) => `${action}: ${n} ${plural(n, 'problem')} to fix`,
    conversations: 'Lists the earlier conversations',
    /** A series of searches in a row shows as one line, each search in place of {}. */
    search: 'Searches the earlier conversations for {}',
    searched: (query: string) => `“${query}”`,
    note: (title: string) => `Writes a note for the developer: “${title}”`,
    checks: 'Starts the site\'s full checks',
    propose: 'Proposes to publish',
    outOfScope: 'Refused: this file can\'t be changed from the Assistant',
    toFix: 'Change refused by the site\'s rules, the Assistant corrects it',
  },

  /** The conversation's own notes and failures (conversation.svelte.ts, memory.ts, photos.ts). */
  conversation: {
    stopped: 'Stopped.',
    newVersion: `A new version of the site has gone online since this page was opened: reload it, then “Try again”. The conversation is kept.`,
    truncated: 'The reply was cut short: it was too long.',
    refused: 'The model refused to answer this request.',
    manySteps: 'The Assistant stopped after many steps: tell it to go on if need be.',
    /** The owner's message when they send only pictures. */
    aPhoto: 'Here is a photo.',
    aPart: 'Here is the part of the page I mean.',
    unreadablePhoto: (name: string | null) =>
      `${name ? `“${name}”` : 'This photo'} doesn't open in the browser: send it as a JPEG or a PNG.`,
    /** A conversation kept by an older version of the tab, whose drafts couldn't be taken up (memory.ts). */
    draftsDropped: (paths: string) =>
      `The Assistant was updated: the changes in progress in this conversation weren't kept (${paths}). Ask for them again in a new conversation.`,
  },

  /** A provider's refusal (providers/common.ts). */
  provider: {
    keyRefused: (provider: string) => `${provider} refuses the key saved for the site: tell the developer.`,
    limited: (provider: string) => `${provider} is limiting requests for now (rate or spending limit): try again in a few minutes.`,
    down: (provider: string) => `${provider} is overloaded or down for now: try again in a few minutes.`,
    interrupted: (detail: string) => `The connection was interrupted: try again. ${detail}`.trim(),
    refused: (provider: string, status: number, detail: string) => `${provider} refused the request (${status}): ${detail}`,
  },

  /** The forge's refusals (forge.ts), with its name: GitHub, GitLab. */
  forge: {
    signedOut: (forge: string) => `${forge} no longer recognises your sign-in: reload the page, and sign in to the CMS again if it asks.`,
    permissions: (forge: string) => `Your ${forge} token doesn't have every permission the Assistant needs: tell the developer.`,
    limited: (forge: string) => `${forge} is limiting requests for now: try again in a few minutes.`,
    refused: (forge: string, status: number, detail: string) => `${forge} refused the request (${status}${detail ? `: ${detail}` : ''}).`,
    log: 'The checks\' log couldn\'t be read.',
  },

  /** The relay's refusals, in the site's Worker (relay.ts). */
  relay: {
    elsewhere: 'This address only serves the site\'s CMS.',
    unknown: 'Unknown address.',
    method: (method: string) => `Only the ${method} method is accepted here.`,
    forgeDown: (forge: string) => `${forge} isn't answering for now: try again in a moment.`,
    cannotWrite: (forge: string) => `Your ${forge} sign-in doesn't allow changing the site: sign in to the CMS again.`,
    log: 'The checks\' log couldn\'t be read.',
    noKey: (provider: string) => `No ${provider} key is saved for this site.`,
    notHttps: (provider: string) => `The address of ${provider} must start with https:// (src/assistant/models.ts).`,
    tooLong: 'Conversation too long: start a new one.',
    unreadable: 'Unreadable request.',
    model: (model: string) => `Model not offered: ${model}.`,
    maxTokens: (field: string, max: number) => `${field} must be given, and at most ${max}.`,
    store: 'store must be false.',
    oneReply: 'One reply at a time.',
  },

  /** Starting the tab, and the drafts (session.svelte.ts). */
  session: {
    noForge: (forge: string) => `The Assistant needs your ${forge} sign-in: sign in to the CMS with ${forge}.`,
    unavailable: 'The Assistant isn\'t available at this address: it works on the site online.',
    noKey: 'No AI key is saved for the site: tell the developer.',
    otherTab: 'The Assistant is already open in another tab: what is done here won\'t be kept.',
    notKept: 'This browser doesn\'t keep the conversations: they will be lost on leaving the page.',
    needed: 'This change can\'t be taken out alone: others need it. Ask the Assistant to undo it, and it will adjust the rest.',
    reinstated: 'Changes brought back, as they were before they were cancelled.',
  },

  /** Checking and publishing the drafts (publication.svelte.ts). */
  publication: {
    /** Before a short line the owner reads in the conversation, the model getting the details. */
    checksNote: (text: string) => `[Checks] ${text}`,
    buildFailed: '[Checks] The test build failed: the Assistant is reading the report.',
    /** The site's checks, as the list of checks names them (a workflow or a job named « Checks »). */
    siteChecks: 'Site checks',
    states: { running: 'running', passed: 'passed', failed: 'failed', cancelled: 'cancelled' },
    publishedMeanwhile: 'These changes were published in the meantime.',
    cancelledMeanwhile: 'The previous check was cancelled in the meantime: check again.',
    following: 'Following the checks…',
    checking: 'Checking the changes…',
    nothing: 'Nothing to publish: the draft is the same as the site.',
    rules: 'The draft doesn\'t follow the site\'s rules yet: the Assistant is correcting it.',
    changedMeanwhile: 'Part of the site changed in the meantime: the Assistant is making its changes again on the new version.',
    sending: 'Sending the changes…',
    building: 'The site is being built at a test address, with all its checks: 3 to 5 minutes.',
    ready: 'Everything is checked: look at the test site, then publish.',
    previewReady: 'The test site is ready: look at it while the checks finish.',
    tooLong: 'The checks didn\'t finish after 25 minutes: tell the developer.',
    problem: 'The checks found a problem: the Assistant is looking into it.',
    changedSince: 'The draft has changed since it was checked: check again before publishing.',
    changed: 'The draft has changed: check again before publishing.',
    publishing: 'Publishing…',
    published: 'Published: the site online will be up to date in 2 to 3 minutes.',
    online: 'It\'s online: the site shows your changes.',
    cancelled: 'Changes cancelled: the draft is the same as the site again.',
    /** The pull request of a check, which the owner opens from « Details for the developer ». */
    pullRequest: {
      summary: 'Changes prepared with the CMS\'s Assistant.',
      files: 'Files:',
      file: (name: string, kind: keyof typeof kinds, path: string) => `- ${name} (${kinds[kind]}): \`${path}\``,
      code: (n: number) =>
        `**Layout or code**: ${n === 1 ? 'one file' : `${n} files`}, written by the model and tried on every page in the preview. The checks must pass before ${owner().name} can publish; the developer can review the changes here first.`,
      prepared: (model: string) => `Prepared in the CMS's “Assistant” tab with ${model}. Published only when ${owner().name} clicks “Publish”.`,
    },
  },

  /** The preview of the page (AssistantPreview.svelte), and the frames that draw it (frame/). */
  preview: {
    region: 'Preview of the page',
    title: 'Preview',
    page: 'Page in the preview',
    /** The pages of the site in another language than the main one, in the page menu. */
    siteIn: (lang: string) => `Site in ${new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? lang}`,
    updating: 'Updating…',
    withChanges: 'With the changes in progress',
    asOnline: 'As on the site online',
    show: 'Show a part',
    showHint: 'Show the Assistant a part of the page: click on it, or draw a frame around it',
    showHow: 'Click on a part of the page, or draw a frame around it. With the keyboard: the arrows, then Enter. Escape to cancel.',
    pictureFailed: 'The picture couldn\'t be made: try again, or describe this part to the Assistant.',
    width: 'Width of the preview',
    computer: 'Computer',
    onComputer: 'On a computer',
    phone: 'Phone',
    onPhone: 'On a phone',
    frame: 'Preview of the page with the changes',
    waiting: (why: string) => `Preview waiting: ${why}`,
    failed: (why: string) => `Preview impossible: ${why}`,
    /** The frames the Assistant draws pages in, out of sight. */
    trials: 'The Assistant\'s trials',
    viewer: 'Page seen by the Assistant',
  },

  /** The tab (Assistant.svelte). */
  tab: {
    retry: 'Try again',
    loadingSite: 'Loading the site…',
    // The conversation.
    assistantSays: 'The Assistant:',
    youSay: 'You:',
    done: 'What the Assistant did',
    showPage: 'Show this page in the preview',
    times: (n: number) => `${n} times in a row`,
    answers: 'Possible answers',
    photo: 'Attached photo',
    part: 'Part of the page shown',
    // The publishing controls, in Sveltia's title row.
    busy: 'The Assistant is working: wait for the end of its reply.',
    checkingButton: 'Checking…',
    checkingWhy: 'The site is being checked at a test address: 3 to 5 minutes.',
    publishing: 'Publishing…',
    publish: 'Publish',
    nothingWhy: 'No changes to publish.',
    check: 'Check',
    checkAgain: 'Check again',
    statusChecking: 'Checking…',
    statusReady: 'Checked: ready to publish',
    statusFailed: 'The check failed',
    statusOnline: 'Online',
    statusPublished: 'Published: online in 2 to 3 minutes',
    changes: 'Changes',
    // The panel of the changes.
    changesTitle: 'Changes in progress',
    none: 'None: the draft is the same as the site online.',
    cancelledOn: (date: string) => `Cancelled on ${date}:`,
    whenDone: 'Possible once the Assistant has finished',
    reinstate: 'Bring back the cancelled changes',
    confirmTakeOut: 'Confirm taking it out',
    keep: 'Keep',
    takeOut: 'Take out',
    takeOutOne: (name: string) => `Take out ${name}`,
    layout: 'These changes touch the layout: look at the preview on a computer and on a phone. The checks must pass before publishing.',
    whatChanges: 'What will change',
    checkHow: '“Check” builds the site at a test address, with all its checks: 3 to 5 minutes. You can then look at it, and publish.',
    goOn: 'You can carry on meanwhile, or close the tab: the check goes on.',
    testSite: 'Open the test site',
    online: 'See the page online',
    confirmCancel: 'Confirm cancelling',
    cancel: 'Cancel the changes',
    details: (forge: string) => `Details for the developer (${forge})`,
    // The two panes, one at a time on a narrow screen.
    pane: 'Pane shown',
    conversation: 'Conversation',
    preview: 'Preview',
    previewUpdated: 'Preview, updated',
    conversationPane: 'Conversation with the Assistant',
    // The conversation's header, its menu and the past conversations.
    back: 'Back to the current conversation',
    conversationOf: (date: string) => `Conversation of ${date}`,
    past: 'Earlier conversations',
    all: 'All the conversations',
    model: 'Model',
    modelOf: 'The model of this conversation',
    new: 'New conversation',
    options: 'Conversation options',
    modelFixed: 'The model is chosen before the first message: to change it, start a new conversation.',
    reread: (date: string, model: string) => `Conversation of ${date}, with ${model}. It can only be read.`,
    confirmDelete: 'Confirm deleting',
    delete: 'Delete this conversation',
    pastIntro: 'Kept on this device, the latest first. The Assistant can also search them for what you mention.',
    // An empty conversation.
    ask: 'Ask for a change to the site in a few words.',
    // Before the site's suggestions (site.ts, suggestions).
    askFor: 'Ask for a change to the site in a few words, for example:',
    promise: 'The Assistant prepares the changes and shows them to you in the preview. Nothing changes on the site until you click “Publish”.',
    messages: 'Messages',
    working: 'The Assistant is working…',
    // A newer version online.
    stale: 'A new version of the site has gone online since this page was opened. Reload it to carry on: the conversation, the changes in progress and your message are kept.',
    reload: 'Reload the page',
    // Writing a message.
    toSend: 'Images to send',
    removeFile: (name: string) => `Remove ${name}`,
    removePart: (n: number) => `Remove part ${n} of the page`,
    placeholder: 'Your request…',
    message: 'Your message',
    attach: 'Attach photos',
    keys: 'Enter sends, Shift+Enter starts a new line',
    stop: 'Stop',
    send: 'Send',
    // The divider between the panes.
    divider: 'Width of the conversation',
    dividerHint: 'Drag to change the width; double-click to go back to the usual width',
  },
};
