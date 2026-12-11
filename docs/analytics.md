# Analytics

The game is a static browser game. There is no backend, no database and no
account system. Analytics is an optional client-side integration; with no
PostHog token configured, it sends nothing and the game is fully playable.

## Audit of the previous setup

`js/analytics.js` already had consent, Do Not Track / GPC handling and a
property allowlist, but `ANALYTICS_ENDPOINT` was empty. Every event stayed in
memory and was never delivered. `js/game.js` already emitted stage, mode, boss
and abandonment events, but not tutorial completion, campaign completion, daily
completion, achievement unlocks, session duration or repeat visits.

## Service

PostHog Cloud (US or EU) is used through its public batch endpoint. The project
token is a public client credential; no private key is involved.

Edit `js/services.js`, or define `window.FRANKENSTEIN_SERVICES` before
`js/main.js`:

```js
window.FRANKENSTEIN_SERVICES = {
  analytics: {
    host: 'https://us.i.posthog.com',
    projectKey: 'phc_public_project_token'
  }
};
```

Equivalent deployment variables if a deployment injects the config:

- `POSTHOG_PROJECT_API_KEY` (public)
- `POSTHOG_HOST`

With empty values, `Analytics` stays disabled and no request is made.

## Events

| Event | When | Useful properties |
| --- | --- | --- |
| `session_start` | consent granted / page load with consent | `firstSession`, `sessionCount`, `returning` |
| `player_returned` | a later visit | `sessionCount` |
| `session_end` | pagehide | `sessionDurationMs` |
| `game_mode_selected` | campaign, Endless or Daily chosen | `mode` |
| `game_started` | a run starts | `mode`, `difficulty` |
| `tutorial_started` | first-run tips begin | `stageId`, `difficulty` |
| `tutorial_completed` | tips finish or are skipped | `tutorialState`, `tutorialStep`, `durationMs` |
| `stage_started` | campaign or mode stage begins | `mode`, `chapterId`, `stageId`, `stageIndex`, `mapId` |
| `stage_completed` / `stage_failed` | run resolves | `outcome`, `cause`, `durationMs`, `difficulty`, `mode` |
| `campaign_completed` | final campaign stage won | `durationMs`, `difficulty` |
| `daily_challenge_completed` | daily challenge won | `challengeKey`, `challengeType`, `score` |
| `achievement_unlocked` | each new achievement | `achievementId`, `achievementCount` |
| `run_abandoned` | leaving a live run | `mode`, `stageId`, `cause` |
| `ad_interstitial` | an interstitial request resolves | `placement`, `completed`, `reason`, `provider` |
| `ad_rewarded` | a rewarded request resolves | `placement`, `completed`, `reason`, `provider` |
| `cosmetic_equipped` | a cosmetic is equipped | `cosmeticId`, `slot` |
| `cosmetic_unlocked` | a rewarded cosmetic is unlocked | `cosmeticId`, `slot`, `provider` |
| `landing_view` | page arrival after consent | `trafficSource` |
| `play_click` | Play or mode button | `mode`, `source` |
| `share_result` | result share action | `mode`, `outcome`, `method`, `shared` |

Existing `enemy_alert`, `boss_awake`, `lab_switch` and
`arctic_final_sprint` events remain. Ad events record whether the portal
actually completed the ad; they never turn a failure into a success.

## Retention questions

- First-session completion: `session_start.firstSession` joined to
  `stage_completed` / `campaign_completed`.
- Tutorial completion: `tutorial_completed.tutorialState`.
- Average session duration: `session_end.sessionDurationMs`.
- Stage completion rates: `stage_started` vs `stage_completed` / `stage_failed`.
- Campaign completion: `campaign_completed`.
- Repeat visits: `player_returned` and `session_start.sessionCount`.
- Daily participation: `stage_started.mode = daily` and
  `daily_challenge_completed`.
- Player return rates: `player_returned` by anonymous ID over time.

## Privacy

- No event is queued or sent before explicit consent.
- GPC / Do Not Track is a binding refusal and cannot be overridden by clicking
  Accept.
- The only identifier is a random local ID created after consent. It is used
  for repeat-visit and session metrics, never for a name or account.
- Withdrawing consent clears the queue, the random ID and the visit counter.
- The property allowlist drops names, emails, free text and unknown fields.
- Requests are cookie-less and analytics failure never affects gameplay.
- The consent banner explains the random ID and the refusal path.

## Local records

All leaderboards, personal bests, campaign progress, XP and achievements remain
in browser cookies. There is no shared or online leaderboard, no submission
endpoint and no server-side validation. Clearing browser storage resets local
records.

## Tests

`npm test` covers:

- no delivery before consent, GPC refusal, withdrawal and identity deletion;
- PostHog batch shape, allowlist filtering, returning visits, session duration,
  offline retry and beacon delivery;
- existing campaign, Arctic, mode and movement regressions.

Browser checks cover consent gating, event instrumentation, refusal silence and
console cleanliness.

## Known limitations

- Analytics retention depends on the PostHog project's data-retention settings.
- No account is required, so a player who clears storage appears as a new
  anonymous visitor.
- Local records are per browser/device and cannot be compared between players.
