// The content's rules, applied by the build (src/content.config.ts) and by the CMS preview (src/preview/pages.ts).
// Each field has its twin in the CMS's form (public/admin/config.yml): change both together.
import { z } from 'astro/zod';

/** The home page's texts. `image` is the image field for the file being read: the build's, or the preview's. */
export function homeSchema<I extends z.ZodType>(image: () => I) {
  return z.object({
    title: z.string().min(1),
    intro: z.string().default(''),
    photo: image().optional(),
    photo_alt: z.string().default(''),
    /** What is still missing, written for the owner: never shown on the site. */
    note: z.string().optional(),
  });
}

/** What every page shares, in every language. */
export const settingsSchema = z.object({
  name: z.string().min(1),
  email: z.string().default(''),
});
