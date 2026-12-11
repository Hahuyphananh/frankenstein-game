# Monétisation et portails

Frankenstein reste un jeu HTML5 statique, sans backend. Les publicités sont
demandées uniquement par un adaptateur commun ; le cœur du jeu ne connaît aucun
SDK de portail.

## Canaux évalués

| Canal | Rôle | Publicité | État |
| --- | --- | --- | --- |
| CrazyGames | Distribution principale, SDK v3 | Interstitiels et rewarded gérés par CrazyGames | Intégration prête, compte et validation à faire |
| GameDistribution | Distribution secondaire, SDK HTML5 | Interstitiels et rewarded gérés par GameDistribution | Intégration prête, `gameId` et validation à faire |
| Site officiel | Version autonome | Aucun réseau publicitaire tiers ; encart sponsor first-party facultatif | Prêt |
| itch.io | Vitrine / téléchargement HTML5 | Pas de SDK publicitaire ; prix libre ou dons possibles | Prêt à publier, sans publicité |

Aucune plateforme n'est considérée comme approuvée. Le jeu ne publie rien et
n'active aucune publicité payante sans accord explicite.

## Adaptateur

`js/ads/` contient :

- `adapter.js` : façade `AdService`, sélection du fournisseur, plafond de
  fréquence et délai maximal.
- `crazygames.js` : SDK v3, `init()`, `ad.requestAd('midgame' | 'rewarded')`,
  `gameplayStart/Stop`, `loadingStart/Stop`.
- `gamedistribution.js` : `GD_OPTIONS`, `gdsdk.showAd()`, événements
  `SDK_GAME_PAUSE`, `SDK_GAME_START`, `SDK_REWARDED_WATCH_COMPLETE`.
- `website.js` : aucun réseau vidéo ; le site garde son encart sponsor.
- `base.js` : contrat commun et résultat normalisé.

Un résultat publicitaire contient toujours `shown`, `completed` et `reason`.
`completed: true` n'est produit que par le callback de fin réel du portail :

- CrazyGames : `adFinished`.
- GameDistribution : `SDK_GAME_START` pour un interstitiel, et
  `SDK_REWARDED_WATCH_COMPLETE` **puis** `SDK_GAME_START` pour un rewarded.

Un SDK absent, un adblock, un ad unfilled, une erreur ou un timeout renvoie
`completed: false`. Aucun code ne simule une publicité.

## Configuration

Aucune variable d'environnement n'est nécessaire : le jeu est statique. La
configuration se fait avant le chargement de `js/main.js`.

### Site officiel (par défaut)

```html
<!-- Aucun override : provider = website -->
```

Encart sponsor facultatif, sans réseau tiers :

```html
<script>
  window.FRANKENSTEIN_PORTAL = {
    provider: 'website',
    sponsor: {
      label: 'Soutien',
      text: 'Cette nuit de chasse est offerte par votre librairie locale.',
      url: 'https://exemple.fr',
      cta: 'Découvrir'
    }
  };
</script>
```

L'encart est dans le menu, jamais sur le plateau. Il ne bloque pas le jeu et
reste inoffensif si un bloqueur de publicité est actif.

### CrazyGames

```html
<script>
  window.FRANKENSTEIN_PORTAL = { provider: 'crazygames' };
</script>
```

Le SDK v3 est chargé par l'adaptateur. Sur `localhost`, CrazyGames utilise son
mode local ; hors de ses domaines, `environment === 'disabled'` et le jeu
continue sans publicité.

### GameDistribution

```html
<script>
  window.FRANKENSTEIN_PORTAL = {
    provider: 'gamedistribution',
    gameId: 'VOTRE_GAME_ID'
  };
</script>
```

Le `gameId` vient du tableau de bord GameDistribution. Sans lui, l'adaptateur
reste inactif et le jeu fonctionne normalement.

### Réglages de fréquence

```js
window.FRANKENSTEIN_PORTAL = {
  provider: 'crazygames',
  ads: {
    minIntervalMs: 120000, // 2 minutes entre deux interstitiels
    maxPerSession: 8
  }
};
```

Les rewarded ne sont pas comptés dans ce plafond : ils sont toujours demandés
par le joueur.

## Emplacements

| Emplacement | Déclencheur | Type | Interruption |
| --- | --- | --- | --- |
| Entre deux étapes | Bouton « Étape suivante » du résultat | Interstitiel | Aucune : le jeu est déjà arrêté |
| Entre deux chapitres | Bouton de résultat quand le chapitre change | Interstitiel | Aucune |
| Après une Chasse sans fin | Bouton « Nouvelle chasse » ou « Menu » du résultat | Interstitiel | Aucune : la session est terminée |
| Apparence | Bouton « Débloquer · pub » de la boutique | Rewarded | Aucune : le joueur est dans un menu |

Il n'y a **pas** de pre-roll, pas de publicité pendant une chasse, pas de
publicité imposée pour finir un objectif et pas de publicité sur l'écran de
pause. Un échec publicitaire continue toujours le flux normal.

## Cosmétiques

La boutique `Apparence` propose des apparences de Créature, des traînées de
Ruée et des titres. Elles sont uniquement visuelles : aucun champ de vitesse,
dégâts, cooldown, vision ou santé n'est modifié.

- `creature-ember` : 500 XP.
- `creature-ash` : succès `campaign`.
- `dash-violet` : 1 200 XP.
- `title-wanderer` : succès `endless-180`.
- `creature-veil` : rewarded facultatif, débloqué seulement après completion.

Les cosmétiques gagnés ne nécessitent aucun achat. Le reward publicitaire est
facultatif et n'est jamais une condition de progression.

## Limites

- Aucun achat intégré ni validation serveur : pas de paiement, pas de monnaie
  premium, pas de synchronisation entre appareils.
- Les revenus dépendent de l'approbation du portail et du fill rate de ses
  annonceurs.
- CrazyGames peut désactiver les publicités en Basic Launch ; le jeu doit
  rester jouable, ce qui est le cas.
- GameDistribution peut ne pas remplir une demande ; l'adaptateur renvoie un
  échec et le jeu continue.
- Le site officiel n'embarque aucun réseau publicitaire tiers. Un encart
  sponsor first-party est fourni ; ajouter un réseau externe demanderait une
  revue de conformité et ne doit pas être fait sur un portail qui l'interdit.
- Les records et cosmétiques restent locaux au navigateur.

## Confidentialité

Les événements publicitaires (`ad_interstitial`, `ad_rewarded`) et cosmétiques
suivent le même consentement que le reste de la mesure d'audience : rien n'est
envoyé sans accord. Les SDK de portail peuvent appliquer leurs propres règles
de consentement et de ciblage ; elles sont gérées par le portail, pas par le
jeu. La page « Confidentialité » explique la mesure d'audience et permet de
retirer l'accord.

## Références officielles

- CrazyGames SDK v3 : https://docs.crazygames.com/sdk/intro/
- CrazyGames publicités : https://docs.crazygames.com/sdk/video-ads/
- CrazyGames exigences publicitaires : https://docs.crazygames.com/requirements/ads/
- GameDistribution SDK HTML5 : https://gamedistribution.com/developers/sdk/html5/
- GameDistribution rewarded : https://github.com/GameDistribution/GD-HTML5/wiki/Rewarded-ads
