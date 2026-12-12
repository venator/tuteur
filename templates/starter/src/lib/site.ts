// What the build reads of the content for every page (the previews read it from the CMS: src/preview/pages.ts).
import { getEntry } from 'astro:content';
import type { Site } from './home';

export async function loadSite(lang: string): Promise<Site> {
  const settings = (await getEntry('settings', 'site'))!.data;
  return { lang, name: settings.name, email: settings.email };
}
