// The site's forge (site.ts, forge): GitHub or GitLab, both behind the same interface (forge.ts).
import { site } from '../site';
import { forgeToken, type Forge } from './forge';
import { GitHub } from './github';
import { GitLab } from './gitlab';

/** The forge of the site, with the owner's token read at each request: signing in to the CMS again is picked up at once. */
export function makeForge(token: () => string = forgeToken): Forge {
  return site().forge.kind === 'gitlab' ? new GitLab(token) : new GitHub(token);
}
