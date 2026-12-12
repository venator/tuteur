// Live previews in the CMS: pages drawn by the site's own components and styles while its owner edits, without a build.
// Every kind of entry the site's preview module lists has one (its ENTRY_TYPES say which page each shows). The styles
// are handed to Sveltia for the preview frame only, so they never reach the CMS interface itself.
import type SveltiaCMS from '@sveltia/cms';
import { previewTemplate } from './template.svelte';
import { absoluteUrls } from './styles';
import type { SitePreview } from './types';

/** Registers the live previews with Sveltia, before CMS.init(). */
export function registerPreviews(CMS: typeof SveltiaCMS, preview: SitePreview) {
  // Sveltia refuses an empty style, and the CMS would not start: a page whose styles are all in the common ones has none.
  const style = (css: string, options: Parameters<typeof CMS.registerPreviewStyle>[1]) => {
    if (css.trim()) CMS.registerPreviewStyle(absoluteUrls(css), options);
  };
  style(preview.commonCss(), { raw: true });
  for (const [type, s] of Object.entries(preview.ENTRY_TYPES)) {
    style(preview.PAGES[s.page].css, { raw: true, collection: s.collection, file: s.file });
    CMS.registerPreviewTemplate(type, previewTemplate(CMS.React, type, preview));
  }
}
