# Marketing et acquisition organique

## Positionnement

**Frankenstein — La Créature traquée** est un jeu d’arcade gothique en 2D
dans lequel le joueur incarne la Créature. Elle fuit Victor, traverse quatre
environnements et doit atteindre les personnes qu’il aime avant d’être
rattrapée.

Promesse courte :

> Échappez à Victor. Traversez quatre mondes. Une seule nuit.

Ce qui est réellement dans le jeu :

- campagne en 4 chapitres et 12 étapes ;
- village, cimetière, laboratoire et Arctique ;
- Victor et ses patrouilles, avec des pouvoirs annoncés ;
- dash qui traverse les murs ;
- Chasse sans fin avec paliers de pression ;
- Défi du jour déterministe, remis à zéro à minuit UTC ;
- trois difficultés ;
- cosmétiques gagnés en jouant ;
- records locaux au navigateur.

Ce qui n’est pas dans le jeu et ne doit pas être annoncé :

- classement en ligne ou compte joueur ;
- multijoueur ;
- achats intégrés ;
- doublage, cinématiques ou monde ouvert ;
- synchronisation entre appareils.

## Site et métadonnées

La page d’accueil contient maintenant :

- un titre explicite : « Frankenstein — La Créature traquée | Jeu d’arcade
  gothique HTML5 » ;
- une description de 160 caractères environ ;
- Open Graph et Twitter Card ;
- une image sociale 1200 × 630 : `screenshots/og-cover.jpg` ;
- un JSON-LD `VideoGame` avec genre, plateforme, langue et prix ;
- un bouton « Jouer maintenant » avec la mention « Gratuit · 4 chapitres ·
  sans installation » ;
- une ligne de compatibilité navigateur dans le pied de page.

Avant une vraie campagne, remplacer les URLs sociales relatives par des URLs
absolues sur le domaine déployé :

```html
<meta property="og:image" content="https://VOTRE-DOMAINE/screenshots/og-cover.jpg" />
<meta property="og:url" content="https://VOTRE-DOMAINE/" />
```

Les scrapers sociaux sont plus fiables avec une URL absolue. Vérifier le
rendu avec les outils de prévisualisation de Facebook, X, LinkedIn et Discord.

## Expérience d’arrivée

- Le jeu est jouable sans compte, sans installation et sans backend.
- Le premier écran explique le rôle et propose directement « Jouer maintenant ».
- Le tutoriel se déclenche dans la première chasse, pas avant.
- Les contrôles clavier et tactiles sont visibles dans « Comment jouer ».
- Le jeu reste jouable si la mesure d’audience est refusée.
- Le jeu reste jouable si une publicité de portail est bloquée ou non remplie.
- Le canvas et le fond sombre évitent un flash blanc au chargement.

Compatibilité annoncée : Chrome, Firefox, Safari et Edge récents, sur ordinateur
et mobile. Les fonctionnalités de partage utilisent l’API native quand elle
existe, puis le presse-papiers, puis un message de repli.

## Plan social

### TikTok

- Format : 9:16, 15–30 s, sous-titres brûlés, aucune intro de logo.
- Rythme : 3 vidéos par semaine pendant 4 semaines, puis 2 par semaine.
- Contenu : near-capture, dash à travers un mur, comparaison de difficultés,
  score Endless, défi du jour.
- Première seconde : action ou question, jamais « voici mon jeu ».
- CTA : « Joue gratuitement dans le navigateur — lien en bio ».
- Mesure : clics UTM `utm_source=tiktok`, rétention 3 s, taux de clic profil.

### Instagram Reels

- Format : 9:16, 15–25 s, esthétique plus léchée, texte court.
- Rythme : 2 Reels par semaine + 2 stories de coulisses.
- Contenu : ambiance gothique, comparaison facile/normal/difficile, avant/après
  d’un cosmétique, extrait de la tempête arctique.
- CTA : « Lien dans la bio » et sticker de sondage en story.
- Mesure : `utm_source=instagram`, partages et enregistrements.

### YouTube Shorts

- Format : 9:16 ou 1:1, 20–45 s, titre searchable.
- Rythme : 2 Shorts par semaine, plus une vidéo longue « devlog » mensuelle.
- Contenu : tutoriel de survie, explication d’un ennemi, run commenté,
  comparaison de difficultés.
- Titres : « Peut-on survivre 3 minutes dans Frankenstein ? », « Le dash qui
  sauve une run ».
- CTA : « Le jeu complet est gratuit — lien dans la description ».
- Mesure : `utm_source=youtube`, vues qualifiées et clics description.

### Reddit

- Ne pas poster la même vidéo dans dix subreddits le même jour.
- Priorité aux démonstrations jouables, aux retours et aux coulisses.
- Toujours lire les règles et les jours de promotion de chaque communauté.
- Répondre aux commentaires avant de poster le lien suivant.
- Mesure : `utm_source=reddit&utm_campaign=<subreddit>`.

### X

- Format : GIF ou vidéo courte, thread de 3–5 posts pour les étapes de dev.
- Rythme : 3 posts par semaine, dont un GIF de gameplay.
- Contenu : bug corrigé, nouvelle zone, comparaison de difficultés, record.
- CTA : lien direct avec UTM, pas de fil de replies automatisé.
- Mesure : `utm_source=x`, clics lien et taux de démarrage.

## Assets à produire

Déjà disponibles :

- `screenshots/og-cover.jpg` — 1200 × 630, partage social.
- `screenshots/portal-thumbnail.jpg` — 512 × 384, vignette portail.
- `screenshots/social-square.jpg` — 1080 × 1080, post carré.
- `screenshots/rage-wake.png` — capture de gameplay large.
- `screenshots/rage-wake-closeup.png` — détail.

À capturer avant la campagne :

- une poursuite dans le village avec Victor visible ;
- le dash qui brise un mur ;
- le cimetière avec reliques et porte ;
- le laboratoire avec levier et Abomination ;
- la tempête arctique et un abri ;
- l’écran de résultat avec un temps ;
- la boutique d’apparence ;
- une comparaison facile / normal / difficile sur la même scène.

Règles de capture :

- 16:9 pour les portails, 9:16 pour les réseaux verticaux.
- Pas de nom de joueur, d’email ou d’onglet personnel visible.
- Pas de musique sous copyright ; utiliser l’audio du jeu ou une piste libre.
- Éviter les captures avec un HUD illisible sur mobile.
- Montrer du gameplay réel, pas une maquette.

## Communauté

Le plan détaillé est dans `docs/community-launch.md`. Principe : participer
avant de promouvoir, publier une seule fois par communauté, et privilégier les
retours et les mises à jour de développement.

## Portails

Les textes, contrôles, listes de fonctionnalités et concepts de vignettes sont
dans `docs/portal-assets.md`.

## Mesure

Le plan de mesure est dans `docs/measurement.md`. Les vues ne suffisent pas :
le tableau de bord doit suivre `landing_view → play_click → game_started →
stage_completed / campaign_completed`, puis les retours.

## Règles de lancement

- Ne pas publier automatiquement sur les réseaux.
- Ne pas acheter de vues, de followers ou de votes.
- Ne pas spammer les subreddits ou les serveurs Discord.
- Ne pas soumettre le jeu à un portail sans validation explicite.
- Corriger un problème de gameplay avant d’augmenter le budget ou la fréquence.
