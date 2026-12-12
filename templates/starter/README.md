# __NAME__

Le site __URL__ : un site Astro, modifiable dans le CMS à l’adresse `/admin/`, avec l’onglet « Assistant » (tuteur).

## Commandes

```sh
npm install
npm run dev      # le site en local, http://localhost:4321/
npm run check    # les types
npm run build    # le site, dans dist/
npm test         # chaque page, sur ordinateur et téléphone
```

## À faire pour la mise en ligne

1. Créer le dépôt __REPO__ sur __FORGE_NAME__ et y pousser ce dossier.
2. Brancher le dépôt à Cloudflare Workers Builds (commande de build : `npm run build`, déploiement : `npx wrangler deploy`).
3. Donner les clés de l’Assistant au Worker : `npx wrangler secret put ANTHROPIC_API_KEY` (ou `OPENAI_API_KEY`).
4. Dans `src/tuteur/site.ts`, remplacer `__ACCOUNT__` dans l’adresse des aperçus par le sous-domaine workers.dev du compte Cloudflare.
5. Se connecter au CMS (`/admin/`) avec un jeton d’accès __FORGE_NAME__.
