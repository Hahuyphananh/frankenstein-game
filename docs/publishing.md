# Checklist de publication

## Commun à toutes les plateformes

- [ ] `npm test` passe (47 tests).
- [ ] Le jeu démarre sans erreur console avec `?debug`.
- [ ] Le jeu reste jouable sans SDK publicitaire et avec un adblock.
- [ ] Les contrôles clavier, tactiles et la pause fonctionnent.
- [ ] Le plein écran et le redimensionnement ne cachent pas le plateau.
- [ ] Le son peut être coupé ; aucune audio ne joue pendant une publicité.
- [ ] La page « Confidentialité » permet d'accepter ou de refuser la mesure
      d'audience.
- [ ] Les records et cosmétiques restent locaux ; aucun nom n'est envoyé.
- [ ] La description française et les captures sont à jour.
- [ ] Aucune publicité réelle n'est utilisée en développement.
- [ ] Le build ne contient ni `node_modules`, ni fichier temporaire, ni clé.

## CrazyGames

Compte / configuration :

- [ ] Compte développeur CrazyGames et fiche de jeu créés.
- [ ] Build configuré avec `window.FRANKENSTEIN_PORTAL = { provider: 'crazygames' }`.
- [ ] Aucun réseau publicitaire externe ajouté.
- [ ] SDK v3 chargé par l'adaptateur ; `init()` attendu avant les appels.
- [ ] `gameplayStart()` au début/reprise, `gameplayStop()` en pause, menu et fin.
- [ ] `loadingStart()` / `loadingStop()` autour de l'initialisation.
- [ ] Publicités uniquement sur les écrans de résultat ou depuis la boutique.
- [ ] `adError` et `environment === 'disabled'` continuent le jeu.
- [ ] Test local sur `localhost` avec le mode local CrazyGames.
- [ ] Test sur l'aperçu CrazyGames avant soumission.

Publication :

- [ ] Archive HTML5 sans dépendance serveur.
- [ ] Poids initial vérifié ; le jeu ne charge pas d'images lourdes.
- [ ] Jaquette et captures respectant les formats CrazyGames.
- [ ] Description, catégorie, contrôles et langues renseignés.
- [ ] Demande de Full Launch si les publicités sont souhaitées.
- [ ] Ne pas publier ni activer les revenus sans accord explicite.

## GameDistribution

Compte / configuration :

- [ ] Compte développeur GameDistribution et jeu uploadé.
- [ ] `gameId` copié depuis le tableau de bord dans
      `window.FRANKENSTEIN_PORTAL.gameId`.
- [ ] `GD_OPTIONS` défini avant le chargement du SDK.
- [ ] `SDK_GAME_PAUSE` coupe le son et met le jeu en pause.
- [ ] `SDK_GAME_START` reprend le jeu et remet le son.
- [ ] `SDK_REWARDED_WATCH_COMPLETE` est la seule source du reward.
- [ ] Interstitiels uniquement sur les boutons de résultat, jamais en jeu.
- [ ] Test avec `gdsdk.openConsole()` et une publicité de test.
- [ ] Vérifier que le jeu reste jouable si `gdsdk` est absent.

Publication :

- [ ] Archive HTML5 uploadée.
- [ ] Publicité de test regardée en entier dans l'iframe d'activation.
- [ ] Attendre la validation de l'intégration avant de demander la publication.
- [ ] Jaquette, description et captures fournies.
- [ ] Ne pas ajouter de réseau publicitaire concurrent.

## Site officiel

- [ ] HTTPS et en-têtes de cache pour les fichiers statiques.
- [ ] `provider: 'website'` (ou absence d'override).
- [ ] Encart sponsor configuré dans `window.FRANKENSTEIN_PORTAL.sponsor`.
- [ ] L'encart est dans le menu, jamais sur le plateau.
- [ ] Le jeu reste complet si l'encart est bloqué ou absent.
- [ ] Aucune publicité interstitielle tierce sur le site.
- [ ] Mesure d'audience désactivée par défaut ; consentement explicite.
- [ ] Page de confidentialité et contact accessibles.
- [ ] Test mobile portrait/paysage et plein écran.
- [ ] Captures d'écran et description à jour.

## itch.io

- [ ] Projet HTML5 créé, archive ZIP avec `index.html` à la racine.
- [ ] Pas de SDK publicitaire ni de publicité intégrée.
- [ ] Prix libre / dons si souhaité ; aucun achat intégré.
- [ ] Jaquette, captures, tags et description renseignés.
- [ ] Mention que les records sont locaux au navigateur.
- [ ] Test dans la visionneuse itch.io et sur mobile.
- [ ] Ne pas promettre de synchronisation ou de classement en ligne.

## Après publication

- [ ] Vérifier les erreurs console sur chaque portail.
- [ ] Vérifier qu'aucune publicité ne se déclenche pendant une chasse.
- [ ] Vérifier qu'un adblock ne casse pas le jeu.
- [ ] Vérifier que les rewarded ne débloquent rien sans completion.
- [ ] Surveiller les retours sur la fréquence des interstitiels.
