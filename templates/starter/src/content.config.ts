import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { homeSchema, settingsSchema } from './lib/schemas';

// The schemas live in src/lib/schemas.ts: the CMS preview applies them too. The page texts are in one folder per
// language (src/content/pages/__LANG__/), so their ids read "__LANG__/home"; the settings are the same in every language.
// The CMS edits the same files (public/admin/config.yml).

const settings = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/settings' }),
  schema: settingsSchema,
});

const pages = defineCollection({
  loader: glob({ pattern: '*/*.yaml', base: './src/content/pages' }),
  schema: ({ image }) => homeSchema(image),
});

export const collections = { settings, pages };
