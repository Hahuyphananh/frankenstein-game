import { formatRunTime } from './timer.js';

/**
 * Share text is deliberately limited to game results. It never includes the
 * player's name, account, free text or a full referrer URL.
 */
export function shareText(result) {
  if (!result) return '';
  const time = (value) => formatRunTime(Number.isFinite(value) ? value : 0);
  const lost = result.outcome === 'lost';

  if (result.mode === 'endless') {
    return lost
      ? `Victor m’a rattrapé après ${time(result.timeMs)} dans la Chasse sans fin de Frankenstein.`
      : `J’ai survécu ${time(result.timeMs)} dans la Chasse sans fin de Frankenstein — ${result.score ?? 0} points.`;
  }
  if (result.mode === 'daily') {
    return lost
      ? `Le Défi du jour de Frankenstein m’a eu. Je retente demain.`
      : `J’ai réussi le Défi du jour de Frankenstein — ${result.score ?? 0} points en ${time(result.timeMs)}.`;
  }
  if (result.campaignFinal) {
    return `J’ai terminé la campagne de Frankenstein en ${time(result.totalTimeMs)} (${result.campaignStats?.difficulty ?? 'Normal'}).`;
  }
  if (!lost && result.stage?.isChapterFinal && result.chapter) {
    return `J’ai terminé le chapitre ${result.chapter.number ?? ''} de Frankenstein en ${time(result.chapterTimeMs)}.`;
  }
  if (result.stage) {
    return lost
      ? `Victor m’a rattrapé à l’étape ${result.stage.index}/${result.stage.total} de Frankenstein.`
      : `J’ai réussi l’étape ${result.stage.index}/${result.stage.total} de Frankenstein en ${time(result.stageTimeMs)}.`;
  }
  return 'Je joue à Frankenstein — La Créature traquée.';
}

/** Strip query/hash so a shared link never carries a private campaign token. */
export function shareUrl(href) {
  try {
    const url = new URL(href);
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return '';
  }
}

/**
 * Marketing attribution without storing a full referrer URL. Only the
 * campaign source or the referring hostname is returned.
 */
export function trafficSource({ href = '', referrer = '', hostname = '' } = {}) {
  try {
    const url = new URL(href || 'https://local.test/');
    const campaign = url.searchParams.get('utm_source') || url.searchParams.get('ref');
    if (campaign) return campaign.trim().slice(0, 80) || 'campaign';

    if (!referrer) return 'direct';
    const host = new URL(referrer).hostname.replace(/^www\./, '');
    if (!host) return 'unknown';
    return host === hostname ? 'internal' : host.slice(0, 80);
  } catch {
    return 'unknown';
  }
}
