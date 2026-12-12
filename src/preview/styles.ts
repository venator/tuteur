// The live previews' styles: a preview frame is a blob: or srcdoc document, where an address like /_astro/font.woff2
// doesn't always resolve: fonts and textures get their full address.
import { origin } from '../paths';

export const absoluteUrls = (css: string) => css.replace(/url\((['"]?)\//g, `url($1${origin()}/`);
