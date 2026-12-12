// The packages the preview frame hands the modules it runs (messages.ts lists them). In a plain module: Svelte's compiler
// refuses svelte/internal in its own files (.svelte, .svelte.ts), and every compiled component imports it.
import * as svelte from 'svelte';
import * as client from 'svelte/internal/client';
import * as discloseVersion from 'svelte/internal/disclose-version';
import * as initOperations from 'svelte/internal/init-operations';
import * as reactivity from 'svelte/reactivity';
import * as store from 'svelte/store';
import * as events from 'svelte/events';
import * as transition from 'svelte/transition';
import * as easing from 'svelte/easing';
import * as animate from 'svelte/animate';
import * as motion from 'svelte/motion';
import * as zod from 'astro/zod';
import * as marked from 'marked';
import * as paths from '../../paths';
import type { Package } from './messages';

export const PACKAGES: Record<Package, object> = {
  svelte,
  'svelte/internal/client': client,
  'svelte/internal/disclose-version': discloseVersion,
  'svelte/internal/init-operations': initOperations,
  'svelte/reactivity': reactivity,
  'svelte/store': store,
  'svelte/events': events,
  'svelte/transition': transition,
  'svelte/easing': easing,
  'svelte/animate': animate,
  'svelte/motion': motion,
  'astro/zod': zod,
  marked,
  'tuteur/paths': paths,
};
