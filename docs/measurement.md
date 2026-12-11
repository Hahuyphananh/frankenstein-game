# Mesure du trafic et des campagnes

## Principe

Les vues ne sont pas un résultat. La mesure utile relie une source à :

1. une visite de la page ;
2. un clic sur « Jouer maintenant » ;
3. un démarrage de partie ;
4. une étape ou une campagne terminée ;
5. un retour du joueur.

Tout passe par l’analytics consenti de Priority 8. Sans consentement, aucun
événement n’est envoyé.

## Événements ajoutés

| Événement | Moment | Propriétés |
| --- | --- | --- |
| `landing_view` | arrivée sur la page, après consentement | `trafficSource` |
| `play_click` | clic sur Jouer / un mode | `mode`, `source` |
| `share_result` | clic sur Partager | `mode`, `outcome`, `method`, `shared` |

Événements existants utiles :

- `game_started` — une partie commence réellement.
- `stage_completed` / `stage_failed` — une étape se termine.
- `campaign_completed` — la campagne est finie.
- `daily_challenge_completed` — le défi du jour est réussi.
- `session_end` — durée de session.
- `player_returned` — retour d’un joueur anonyme.

## Sources

`trafficSource` est calculé sans conserver l’URL complète :

- `utm_source` ou `ref` s’il est présent ;
- sinon le hostname du référent, sans `www` ;
- `direct` sans référent ;
- `internal` pour une navigation interne ;
- `unknown` si l’URL est invalide.

Exemples de liens :

```
https://VOTRE-DOMAINE/?utm_source=tiktok&utm_medium=short&utm_campaign=launch_2026_12
https://VOTRE-DOMAINE/?utm_source=reddit&utm_medium=post&utm_campaign=webgames_launch
https://VOTRE-DOMAINE/?utm_source=youtube&utm_medium=short&utm_campaign=endless_60s
https://VOTRE-DOMAINE/?utm_source=x&utm_medium=thread&utm_campaign=launch_thread
```

Ne pas mettre de nom, d’email, d’identifiant de joueur ou de paramètre privé
dans une URL de campagne.

## Tableau de bord minimal

Créer quatre insights :

1. **Acquisition** — `landing_view` par `trafficSource`.
2. **Intention** — `play_click` / `landing_view` par source.
3. **Activation** — `game_started` / `play_click` par source.
4. **Rétention** — `player_returned` et `session_end` par cohorte.

Puis, si le volume le permet :

- taux de complétion de la première étape ;
- taux de complétion d’un chapitre ;
- taux de campagne terminée ;
- partages par mode ;
- temps de session médian.

## Lecture des résultats

- Un pic de `landing_view` sans `play_click` signale un problème de promesse,
  de page ou de bouton.
- Un pic de `play_click` sans `game_started` signale un problème de chargement
  ou de consentement.
- Un pic de `game_started` sans `stage_completed` signale un problème de
  difficulté, de contrôles ou de compréhension.
- Un bon taux de démarrage mais peu de retours signale un problème de rétention,
  pas nécessairement de trafic.
- Les vues, likes et abonnés sont des indicateurs de portée, pas de succès.

## Comparaison de campagnes

Attendre au moins 7 jours et un volume suffisant avant de conclure. Comparer
les campagnes à format et audience comparables. Ne pas attribuer une hausse à
une vidéo si plusieurs posts ont été publiés le même jour.

## Limites

- Pas de backend : pas d’identité cross-device.
- Le consentement est obligatoire ; les chiffres sous-estiment donc une partie
  du trafic.
- Les bloqueurs de publicité peuvent bloquer l’analytics.
- Les records et cosmétiques restent locaux.
- Les UTM sont la seule attribution fiable ; le référent est souvent absent
  dans les applications mobiles.
- Aucune campagne ne doit être déclarée « réussie » sur la seule base des vues.

## Plan de test avant campagne

1. Ouvrir le jeu avec `?utm_source=test&utm_medium=qa`.
2. Accepter la mesure d’audience.
3. Vérifier `landing_view` avec `trafficSource = test`.
4. Cliquer sur Jouer, vérifier `play_click`.
5. Terminer une étape, vérifier `stage_completed`.
6. Partager un résultat, vérifier `share_result`.
7. Recharger la page, vérifier `player_returned` au deuxième passage.
8. Refuser la mesure, vérifier qu’aucun événement n’est envoyé.
