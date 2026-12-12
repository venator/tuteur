// The sources of the modules the « Assistant »'s preview frame holds as built (frame.ts: keep the two lists together),
// as text, and the address of every file the stylesheets may point to. Loaded by tuteur only once a draft changes code.
export const SOURCES = import.meta.glob<string>(
  ['/src/components/**/*.{svelte,ts}', '/src/lib/*.ts', '!/src/lib/site.ts', '/src/preview/*.{svelte,ts}', '/src/styles/**/*.css'],
  { query: '?raw', import: 'default', eager: true },
);

export const FILES = import.meta.glob<string>('/src/assets/**/*.{webp,png,jpg,jpeg,avif,gif,svg,woff2}', {
  query: '?url',
  import: 'default',
  eager: true,
});
