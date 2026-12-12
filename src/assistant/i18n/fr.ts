/**
 * What the owner reads in the CMS « Assistant » tab, in French, as the rest of the CMS they use (config.yml): the
 * tab itself, the names of the changes, what the Assistant did, the messages of the publication and the failures. A
 * second language adds a file beside this one.
 *
 * What the model reads is English, in the code (instructions.ts, tools.ts). The site's own words are in src/i18n/,
 * which the model may change; these, not. The owner's name comes from the site's description (site.ts).
 */
import { owner } from '../../site';

/** A change of the drafts (workspace.svelte.ts), as the list of changes and the pull request name it. */
const kinds = { added: 'ajouté', modified: 'modifié', deleted: 'supprimé' };

const plural = (n: number, one: string, many = `${one}s`) => (n > 1 ? many : one);

export const fr = {
  /** For dates and times: « 8 décembre 2026 à 14:05 ». */
  locale: 'fr-FR',

  /** The tab while its code loads, in Sveltia's page (register.ts). */
  loading: 'Chargement de l’Assistant…',
  loadFailed: (e: string) => `L’Assistant n’a pas pu se charger : rechargez la page. (${e})`,
  /** The tab's button in Sveltia's menu, with a dot (mark.svelte.ts). */
  mark: { working: 'Assistant, au travail', unread: 'Assistant, du nouveau à lire' },

  /** A file of the site as the owner would name it (tools.ts, label()). */
  files: {
    /** An entry the site doesn't name itself (site.ts, label). */
    entry: (slug: string) => `l’entrée « ${slug} »`,
    home: 'la page d’accueil',
    page: (name: string) => `la page « ${name} »`,
    photo: (name: string) => `la photo « ${name} »`,
    image: (name: string) => `l’image « ${name} »`,
    component: (name: string) => `la mise en page (${name})`,
    style: (name: string) => `les styles (${name})`,
    logic: (name: string) => `le code des pages (${name})`,
    words: (name: string) => `les mots de l’interface (${name})`,
    template: (name: string) => `la structure des pages (${name})`,
    structure: (name: string) => `la structure du site (${name})`,
    /** A content file of the site in another language. */
    inLanguage: (what: string, lang: string) => `${what}, en ${new Intl.DisplayNames(['fr'], { type: 'language' }).of(lang) ?? lang}`,
  },
  kinds,

  /** What the Assistant did, one line each in the conversation (tools.ts). */
  actions: {
    read: (file: string) => `Lit ${file}`,
    view: (file: string) => `Regarde ${file}`,
    colors: (file: string) => `Relève les couleurs de ${file}`,
    make: (made: string, from: string) => `Fabrique ${made} à partir de ${from}`,
    contrast: 'Mesure le contraste des couleurs',
    write: (file: string) => `Modifie ${file}`,
    takeOut: (file: string) => `Retire ${file}`,
    delete: (file: string) => `Supprime ${file}`,
    add: (file: string) => `Ajoute ${file}`,
    look: (file: string, width: number) =>
      `Regarde ${file} ${width === 1280 ? 'sur ordinateur' : width === 390 ? 'sur téléphone' : `à ${width} pixels de large`}`,
    audit: (file: string) => `Vérifie l’accessibilité de ${file}`,
    toCorrect: (action: string, n: number) => `${action} : ${n} ${plural(n, 'problème')} à corriger`,
    conversations: 'Liste les conversations précédentes',
    /** A series of searches in a row shows as one line, each search in place of {}. */
    search: 'Cherche {} dans les conversations précédentes',
    searched: (query: string) => `« ${query} »`,
    note: (title: string) => `Écrit une note pour le développeur : « ${title} »`,
    checks: 'Lance les vérifications complètes du site',
    propose: 'Propose de publier',
    outOfScope: 'Refusé : ce fichier ne se modifie pas depuis l’Assistant',
    toFix: 'Modification refusée par les règles du site, l’Assistant corrige',
  },

  /** The conversation's own notes and failures (conversation.svelte.ts, memory.ts, photos.ts). */
  conversation: {
    stopped: 'Arrêté.',
    newVersion: 'Une nouvelle version du site est en ligne depuis l’ouverture de cette page : rechargez-la, puis « Réessayer ». La conversation est gardée.',
    truncated: 'La réponse a été coupée : elle était trop longue.',
    refused: 'Le modèle a refusé de répondre à cette demande.',
    manySteps: 'L’Assistant s’est arrêté après de nombreuses étapes : dites-lui de continuer si besoin.',
    /** The owner's message when they send only pictures. */
    aPhoto: 'Voici une photo.',
    aPart: 'Voici la partie de la page dont je parle.',
    unreadablePhoto: (name: string | null) =>
      `${name ? `« ${name} »` : 'Cette photo'} ne s’ouvre pas dans le navigateur : envoyez-la en JPEG ou en PNG.`,
    /** A conversation kept by an older version of the tab, whose drafts couldn't be taken up (memory.ts). */
    draftsDropped: (paths: string) =>
      `Mise à jour de l’Assistant : les modifications en cours de cette conversation n’ont pas été gardées (${paths}). Demandez-les de nouveau dans une nouvelle conversation.`,
  },

  /** A provider's refusal (providers/common.ts). */
  provider: {
    keyRefused: (provider: string) => `${provider} refuse la clé enregistrée pour le site : à signaler au développeur.`,
    limited: (provider: string) => `${provider} limite les demandes pour l’instant (débit ou plafond de dépenses) : réessayez dans quelques minutes.`,
    down: (provider: string) => `${provider} est surchargé ou en panne pour l’instant : réessayez dans quelques minutes.`,
    interrupted: (detail: string) => `La connexion a été interrompue : réessayez. ${detail}`.trim(),
    refused: (provider: string, status: number, detail: string) => `${provider} a refusé la demande (${status}) : ${detail}`,
  },

  /** The forge's refusals (forge.ts), with its name: GitHub, GitLab. */
  forge: {
    signedOut: (forge: string) => `${forge} ne reconnaît plus votre connexion : rechargez la page, et reconnectez-vous au CMS s’il vous le demande.`,
    permissions: (forge: string) =>
      `Votre jeton ${forge} n’a pas toutes les autorisations dont l’Assistant a besoin : à signaler au développeur.`,
    limited: (forge: string) => `${forge} limite les demandes pour l’instant : réessayez dans quelques minutes.`,
    refused: (forge: string, status: number, detail: string) => `${forge} a refusé la demande (${status}${detail ? ` : ${detail}` : ''}).`,
    log: 'Le journal des vérifications n’a pas pu être lu.',
  },

  /** The relay's refusals, in the site's Worker (worker/assistant.ts). */
  relay: {
    elsewhere: 'Cette adresse ne sert que le CMS du site.',
    unknown: 'Adresse inconnue.',
    method: (method: string) => `Seule la méthode ${method} est acceptée ici.`,
    forgeDown: (forge: string) => `${forge} ne répond pas pour l’instant : réessayez dans un moment.`,
    cannotWrite: (forge: string) => `Votre connexion ${forge} ne permet pas de modifier le site : reconnectez-vous au CMS.`,
    log: 'Le journal des vérifications n’a pas pu être lu.',
    noKey: (provider: string) => `Aucune clé ${provider} n’est enregistrée pour ce site.`,
    notHttps: (provider: string) => `L’adresse de ${provider} doit commencer par https:// (src/assistant/models.ts).`,
    tooLong: 'Conversation trop longue : commencez-en une nouvelle.',
    unreadable: 'Requête illisible.',
    model: (model: string) => `Modèle non proposé : ${model}.`,
    maxTokens: (field: string, max: number) => `${field} doit être donné, et au plus ${max}.`,
    store: 'store doit valoir false.',
    oneReply: 'Une seule réponse à la fois.',
  },

  /** Starting the tab, and the drafts (session.svelte.ts). */
  session: {
    noForge: (forge: string) => `L’Assistant a besoin de votre connexion ${forge} : connectez-vous au CMS avec ${forge}.`,
    unavailable: 'L’Assistant n’est pas disponible à cette adresse : il fonctionne sur le site en ligne.',
    noKey: 'Aucune clé d’IA n’est enregistrée pour le site : à signaler au développeur.',
    otherTab: 'L’Assistant est déjà ouvert dans un autre onglet : ce qui se fait ici ne sera pas gardé.',
    notKept: 'Ce navigateur ne garde pas les conversations : elles seront perdues en quittant la page.',
    needed: 'Cette modification ne se retire pas seule : d’autres en ont besoin. Demandez à l’Assistant de la défaire, il ajustera le reste.',
    reinstated: 'Modifications rétablies, telles qu’elles étaient avant l’annulation.',
  },

  /** Checking and publishing the drafts (publication.svelte.ts). */
  publication: {
    /** Before a short line the owner reads in the conversation, the model getting the details. */
    checksNote: (text: string) => `[Vérifications] ${text}`,
    buildFailed: '[Vérifications] La construction de test a échoué : l’Assistant lit le rapport.',
    /** The site's workflow (.github/workflows/verifications.yml), as the list of checks names it. */
    siteChecks: 'Vérifications du site',
    states: { running: 'en cours', passed: 'réussi', failed: 'échec', cancelled: 'annulé' },
    publishedMeanwhile: 'Ces modifications ont été publiées entre-temps.',
    cancelledMeanwhile: 'La vérification précédente a été annulée entre-temps : vérifiez à nouveau.',
    following: 'Suivi des vérifications…',
    checking: 'Vérification des modifications…',
    nothing: 'Rien à publier : le brouillon est identique au site.',
    rules: 'Le brouillon ne respecte pas encore les règles du site : l’Assistant corrige.',
    changedMeanwhile: 'Une partie du site a changé entre-temps : l’Assistant refait ses modifications sur la nouvelle version.',
    sending: 'Envoi des modifications…',
    building: 'Le site est construit sur une adresse de test, avec toutes ses vérifications : 3 à 5 minutes.',
    ready: 'Tout est vérifié : regardez le site de test, puis publiez.',
    previewReady: 'Le site de test est prêt : regardez-le pendant que les vérifications se terminent.',
    tooLong: 'Les vérifications n’ont pas abouti après 25 minutes : à signaler au développeur.',
    problem: 'Les vérifications ont trouvé un problème : l’Assistant regarde.',
    changedSince: 'Le brouillon a changé depuis la vérification : vérifiez à nouveau avant de publier.',
    changed: 'Le brouillon a changé : vérifiez à nouveau avant de publier.',
    publishing: 'Publication…',
    published: 'Publié : le site en ligne sera à jour dans 2 à 3 minutes.',
    online: 'C’est en ligne : le site montre vos modifications.',
    cancelled: 'Modifications annulées : le brouillon est de nouveau identique au site.',
    /** The pull request of a check, which the owner opens from « Détails pour le développeur ». */
    pullRequest: {
      summary: 'Modifications préparées avec l’Assistant du CMS.',
      files: 'Fichiers :',
      file: (name: string, kind: keyof typeof kinds, path: string) => `- ${name} (${kinds[kind]}) : \`${path}\``,
      code: (n: number) =>
        `**Mise en page ou code** : ${n === 1 ? 'un fichier' : `${n} fichiers`}, écrits par le modèle et essayés sur toutes les pages dans l’aperçu. Les vérifications doivent passer avant que ${owner().name} puisse publier ; le développeur peut relire les changements ici avant.`,
      prepared: (model: string) => `Préparé dans l’onglet « Assistant » du CMS avec ${model}. Publié seulement quand ${owner().name} clique sur « Publier ».`,
    },
  },

  /** The preview of the page (AssistantPreview.svelte), and the frames that draw it (frame/). */
  preview: {
    region: 'Aperçu de la page',
    title: 'Aperçu',
    page: 'Page de l’aperçu',
    /** The pages of the site in another language than the main one, in the page menu. */
    siteIn: (lang: string) => `Site en ${new Intl.DisplayNames(['fr'], { type: 'language' }).of(lang) ?? lang}`,
    updating: 'Mise à jour…',
    withChanges: 'Avec les modifications en cours',
    asOnline: 'Comme sur le site en ligne',
    show: 'Montrer une partie',
    showHint: 'Montrer à l’Assistant une partie de la page : cliquez dessus, ou tracez un cadre autour',
    showHow: 'Cliquez sur une partie de la page, ou tracez un cadre autour. Au clavier : les flèches, puis Entrée. Échap pour annuler.',
    pictureFailed: 'Image impossible à faire : réessayez, ou décrivez cette partie à l’Assistant.',
    width: 'Largeur de l’aperçu',
    computer: 'Ordinateur',
    onComputer: 'Sur ordinateur',
    phone: 'Téléphone',
    onPhone: 'Sur téléphone',
    frame: 'Aperçu de la page avec les modifications',
    waiting: (why: string) => `Aperçu en attente : ${why}`,
    failed: (why: string) => `Aperçu impossible : ${why}`,
    /** The frames the Assistant draws pages in, out of sight. */
    trials: 'Essais de l’Assistant',
    viewer: 'Page vue par l’Assistant',
  },

  /** The tab (Assistant.svelte). */
  tab: {
    retry: 'Réessayer',
    loadingSite: 'Chargement du site…',
    // The conversation.
    assistantSays: 'L’Assistant :',
    youSay: 'Vous :',
    done: 'Ce que l’Assistant a fait',
    showPage: 'Montrer cette page dans l’aperçu',
    times: (n: number) => `${n} fois de suite`,
    answers: 'Réponses possibles',
    photo: 'Photo jointe',
    part: 'Partie de la page montrée',
    // The publishing controls, in Sveltia's title row.
    busy: 'L’Assistant travaille : attendez la fin de sa réponse.',
    checkingButton: 'Vérification…',
    checkingWhy: 'Le site est vérifié à une adresse de test : 3 à 5 minutes.',
    publishing: 'Publication…',
    publish: 'Publier',
    nothingWhy: 'Aucune modification à publier.',
    check: 'Vérifier',
    checkAgain: 'Vérifier à nouveau',
    statusChecking: 'Vérification en cours…',
    statusReady: 'Vérifié : prêt à publier',
    statusFailed: 'La vérification a échoué',
    statusOnline: 'En ligne',
    statusPublished: 'Publié : en ligne dans 2 à 3 minutes',
    changes: 'Modifications',
    // The panel of the changes.
    changesTitle: 'Modifications en cours',
    none: 'Aucune : le brouillon est identique au site en ligne.',
    cancelledOn: (date: string) => `Annulées le ${date} :`,
    whenDone: 'Possible quand l’Assistant aura fini',
    reinstate: 'Rétablir les modifications annulées',
    confirmTakeOut: 'Confirmer le retrait',
    keep: 'Garder',
    takeOut: 'Retirer',
    takeOutOne: (name: string) => `Retirer ${name}`,
    layout: 'Ces modifications touchent la mise en page : regardez l’aperçu sur ordinateur et sur téléphone. Les vérifications doivent réussir avant de publier.',
    whatChanges: 'Ce qui va changer',
    checkHow: '« Vérifier » construit le site à une adresse de test, avec toutes ses vérifications : 3 à 5 minutes. Vous pourrez ensuite le regarder, puis publier.',
    goOn: 'Vous pouvez continuer pendant ce temps, ou fermer l’onglet : la vérification se poursuit.',
    testSite: 'Ouvrir le site de test',
    online: 'Voir la page en ligne',
    confirmCancel: 'Confirmer l’annulation',
    cancel: 'Annuler les modifications',
    details: (forge: string) => `Détails pour le développeur (${forge})`,
    // The two panes, one at a time on a narrow screen.
    pane: 'Volet affiché',
    conversation: 'Conversation',
    preview: 'Aperçu',
    previewUpdated: 'Aperçu, mis à jour',
    conversationPane: 'Conversation avec l’Assistant',
    // The conversation's header, its menu and the past conversations.
    back: 'Revenir à la conversation en cours',
    conversationOf: (date: string) => `Conversation du ${date}`,
    past: 'Conversations précédentes',
    all: 'Toutes les conversations',
    model: 'Modèle',
    modelOf: 'Le modèle de cette conversation',
    new: 'Nouvelle conversation',
    options: 'Options de la conversation',
    modelFixed: 'Le modèle se choisit avant le premier message : pour en changer, commencez une nouvelle conversation.',
    reread: (date: string, model: string) => `Conversation du ${date}, avec ${model}. Elle se relit seulement.`,
    confirmDelete: 'Confirmer la suppression',
    delete: 'Supprimer cette conversation',
    pastIntro: 'Gardées sur cet appareil, la dernière d’abord. L’Assistant peut aussi y chercher ce dont vous parlez.',
    // An empty conversation.
    ask: 'Demandez une modification du site en quelques mots.',
    // Before the site's suggestions (site.ts, suggestions).
    askFor: 'Demandez une modification du site en quelques mots, par exemple :',
    promise: 'L’Assistant prépare les modifications et vous les montre dans l’aperçu. Rien ne change sur le site avant votre clic sur « Publier ».',
    messages: 'Messages',
    working: 'L’Assistant travaille…',
    // A newer version online.
    stale: 'Une nouvelle version du site est en ligne depuis l’ouverture de cette page. Rechargez-la pour continuer : la conversation, les modifications en cours et votre message sont gardés.',
    reload: 'Recharger la page',
    // Writing a message.
    toSend: 'Images à envoyer',
    removeFile: (name: string) => `Retirer ${name}`,
    removePart: (n: number) => `Retirer la partie de la page ${n}`,
    placeholder: 'Votre demande…',
    message: 'Votre message',
    attach: 'Joindre des photos',
    keys: 'Entrée envoie, Maj+Entrée va à la ligne',
    stop: 'Arrêter',
    send: 'Envoyer',
    // The divider between the panes.
    divider: 'Largeur de la conversation',
    dividerHint: 'Glissez pour changer la largeur ; double-clic pour revenir à la largeur habituelle',
  },
};

export type AssistantWords = typeof fr;
