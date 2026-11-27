// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay — Viral Shareable Result Card Generator & WhatsApp Share Builders
// Generates crisp 1200x630 (X/OG) and 1080x1920 (WhatsApp Status/TikTok) PNGs.
// ═══════════════════════════════════════════════════════════════════════════════

export interface MatchCardSpec {
  tournamentName: string;
  gameName: string;
  roundLabel: string;
  player1Name: string;
  player2Name: string;
  scoreLabel: string;
  winnerName?: string | null;
  isVerified?: boolean;
  matchUrl: string;
}

export type ShareCardAspect = 'landscape' | 'story';

export function buildWhatsAppShareUrl(spec: MatchCardSpec): string {
  const headline = spec.winnerName
    ? `🏆 ${spec.winnerName} won ${spec.scoreLabel} in ${spec.tournamentName}!`
    : `⚔️ ${spec.player1Name} vs ${spec.player2Name} (${spec.scoreLabel}) — ${spec.tournamentName}`;
  const text = `${headline}\n🎮 ${spec.gameName} · ${spec.roundLabel}\nView verified match on PulsePlay:\n${spec.matchUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildXShareUrl(spec: MatchCardSpec): string {
  const text = spec.winnerName
    ? `${spec.winnerName} takes it (${spec.scoreLabel}) in ${spec.tournamentName} on @PulsePlay! #PulsePlay #MobileEsports`
    : `${spec.player1Name} vs ${spec.player2Name} (${spec.scoreLabel}) — ${spec.tournamentName} on PulsePlay!`;
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(spec.matchUrl)}`;
}

/**
 * Renders a branded PulsePlay match result card onto an HTMLCanvasElement
 * and returns a PNG data URL ready for download or Web Share API.
 */
export function renderMatchCardDataUrl(
  spec: MatchCardSpec,
  aspect: ShareCardAspect = 'landscape'
): string | null {
  if (typeof document === 'undefined') return null;
  const width = aspect === 'story' ? 1080 : 1200;
  const height = aspect === 'story' ? 1920 : 630;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#070b14');
  grad.addColorStop(0.55, '#0e172a');
  grad.addColorStop(1, '#082f49');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Accent top bar
  ctx.fillStyle = '#06b6d4';
  ctx.fillRect(0, 0, width, 10);

  // Header brand
  ctx.fillStyle = '#22d3ee';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    spec.isVerified ? 'PULSEPLAY · VERIFIED MATCH RESULT' : 'PULSEPLAY · MATCH SCORECARD',
    width / 2,
    aspect === 'story' ? 220 : 95
  );

  // Tournament & Game
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${aspect === 'story' ? 52 : 44}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(spec.tournamentName.slice(0, 38), width / 2, aspect === 'story' ? 320 : 165);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${spec.gameName}  ·  ${spec.roundLabel}`, width / 2, aspect === 'story' ? 380 : 215);

  // Center Score Box
  const centerY = aspect === 'story' ? height / 2 : 375;
  ctx.fillStyle = 'rgba(6, 182, 212, 0.14)';
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
  ctx.lineWidth = 3;
  const boxW = width - 160;
  const boxH = aspect === 'story' ? 420 : 210;
  ctx.beginPath();
  ctx.roundRect(80, centerY - boxH / 2, boxW, boxH, 28);
  ctx.fill();
  ctx.stroke();

  // Players & Score
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${aspect === 'story' ? 56 : 42}px system-ui, -apple-system, sans-serif`;
  if (aspect === 'story') {
    ctx.fillText(spec.player1Name.slice(0, 22), width / 2, centerY - 105);
    ctx.fillStyle = '#22d3ee';
    ctx.font = '900 104px system-ui, -apple-system, sans-serif';
    ctx.fillText(spec.scoreLabel, width / 2, centerY + 25);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px system-ui, -apple-system, sans-serif';
    ctx.fillText(spec.player2Name.slice(0, 22), width / 2, centerY + 135);
  } else {
    ctx.textAlign = 'right';
    ctx.fillText(spec.player1Name.slice(0, 18), width / 2 - 140, centerY + 14);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#22d3ee';
    ctx.font = '900 76px system-ui, -apple-system, sans-serif';
    ctx.fillText(spec.scoreLabel, width / 2, centerY + 24);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
    ctx.fillText(spec.player2Name.slice(0, 18), width / 2 + 140, centerY + 14);
  }

  // Winner & Footer
  ctx.textAlign = 'center';
  if (spec.winnerName) {
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
    ctx.fillText(`WINNER: ${spec.winnerName.toUpperCase()}`, width / 2, aspect === 'story' ? height - 340 : 540);
  }

  ctx.fillStyle = '#64748b';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('pulseplay.gg  ·  Compete. Verify. Win.', width / 2, height - 42);

  return canvas.toDataURL('image/png');
}
