import { vitePreprocess } from '@astrojs/svelte';

export default {
  preprocess: vitePreprocess(),
  // The CMS preview keeps the components mounted and changes their props as the owner types: a value worked out once
  // from a prop (`const t = page.title`) would keep its first value. Write it `const t = $derived(page.title)`; the
  // build refuses the frozen form.
  onwarn(warning, handler) {
    if (warning.code === 'state_referenced_locally') {
      const line = warning.start ? `:${warning.start.line}` : '';
      throw new Error(`${warning.filename}${line}: ${warning.message} Write the value with $derived(…).`);
    }
    handler(warning);
  },
};
