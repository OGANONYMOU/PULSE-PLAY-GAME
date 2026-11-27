// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay — Client-Side Scoreboard OCR Pre-Verification
// Lazily loads tesseract.js in a Web Worker only when a player uploads proof.
// Supports: eFootball / EA FC, Call of Duty Mobile (MP & BR), PUBG Mobile, Free Fire.
// ═══════════════════════════════════════════════════════════════════════════════

export type OcrGameFamily = 'efootball' | 'codm' | 'pubg' | 'free_fire' | 'generic';

export interface OcrExtractedScore {
  gameFamily: OcrGameFamily;
  homeScore?: number;
  awayScore?: number;
  placement?: number;
  totalPlayers?: number;
  kills?: number;
  damage?: number;
  outcome?: 'victory' | 'defeat' | 'draw';
  extraTimeOrPens?: boolean;
  summary: string;
}

export interface OcrScanResult {
  gameFamily: OcrGameFamily;
  rawText: string;
  confidence: number; // 0-100 from Tesseract (or heuristic fallback)
  extracted: OcrExtractedScore;
  durationMs: number;
}

export interface ReportedScoreInput {
  homeScore?: number | null;
  awayScore?: number | null;
  placement?: number | null;
  kills?: number | null;
}

export interface OcrComparisonResult {
  status: 'match' | 'mismatch' | 'inconclusive';
  reason: string;
  shouldFlag: boolean;
}

/** Map a tournament/game title string to the closest OCR parser family. */
export function detectGameFamily(gameName?: string | null): OcrGameFamily {
  const lc = (gameName ?? '').toLowerCase();
  if (lc.includes('efootball') || lc.includes('pes') || lc.includes('fifa') || lc.includes('ea fc') || lc.includes('fc 2')) {
    return 'efootball';
  }
  if (lc.includes('cod') || lc.includes('call of duty')) {
    return 'codm';
  }
  if (lc.includes('pubg') || lc.includes('bgmi')) {
    return 'pubg';
  }
  if (lc.includes('free fire') || lc.includes('ff max')) {
    return 'free_fire';
  }
  return 'generic';
}

function normalizeOcrText(raw: string): string {
  return raw
    .replace(/[–—−]/g, '-')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function parseEfootball(text: string): OcrExtractedScore {
  const upper = text.toUpperCase();
  const extraTimeOrPens = /\b(ET|AET|PEN|PENS|PENALTIES|PK)\b/.test(upper);

  // Prefer scorelines near FULL TIME / FT / RESULT, otherwise first plausible X - Y or X : Y
  const scoreRegex = /(?<![\d.])(\d{1,2})\s*[-:]\s*(\d{1,2})(?![\d.])/g;
  let homeScore: number | undefined;
  let awayScore: number | undefined;

  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const prioritized = [
    ...lines.filter((l) => /full\s*time|\bft\b|score|result|match/i.test(l)),
    ...lines,
  ];

  for (const line of prioritized) {
    // Skip timestamps like 90:00 or 12:45
    if (/\b(?:[3-9]\d|\d{2})\s*:\s*[0-5]\d\b/.test(line) && !/[-]\s*\d/.test(line)) {
      continue;
    }
    scoreRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = scoreRegex.exec(line)) !== null) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (a >= 0 && a <= 25 && b >= 0 && b <= 25) {
        homeScore = a;
        awayScore = b;
        break;
      }
    }
    if (homeScore !== undefined) break;
  }

  let outcome: 'victory' | 'defeat' | 'draw' | undefined;
  if (/\b(VICTORY|YOU WIN|WIN)\b/.test(upper)) outcome = 'victory';
  else if (/\b(DEFEAT|YOU LOSE|LOSS)\b/.test(upper)) outcome = 'defeat';
  else if (/\b(DRAW)\b/.test(upper)) outcome = 'draw';
  else if (homeScore !== undefined && awayScore !== undefined) {
    outcome = homeScore > awayScore ? 'victory' : homeScore < awayScore ? 'defeat' : 'draw';
  }

  const summary =
    homeScore !== undefined && awayScore !== undefined
      ? `Detected scoreline ${homeScore} - ${awayScore}${extraTimeOrPens ? ' (ET/Pen)' : ''}`
      : outcome
        ? `Detected match outcome: ${outcome}`
        : 'No clear scoreline detected';

  return { gameFamily: 'efootball', homeScore, awayScore, outcome, extraTimeOrPens, summary };
}

function parseCodm(text: string): OcrExtractedScore {
  const upper = text.toUpperCase();
  let outcome: 'victory' | 'defeat' | 'draw' | undefined;
  if (/\bVICTORY\b/.test(upper)) outcome = 'victory';
  else if (/\bDEFEAT\b/.test(upper)) outcome = 'defeat';
  else if (/\bDRAW\b/.test(upper)) outcome = 'draw';

  // BR placement e.g. #1/100, RANK #2, 1/100
  let placement: number | undefined;
  let totalPlayers: number | undefined;
  const brRank = upper.match(/(?:RANK\s*)?#?\s*(\d{1,3})\s*\/\s*(100|99|50|40)/) || upper.match(/RANK\s*#?\s*(\d{1,2})\b/);
  if (brRank) {
    placement = Number(brRank[1]);
    if (brRank[2]) totalPlayers = Number(brRank[2]);
  }

  // MP scoreline e.g. 150 - 112 or 5 - 3
  let homeScore: number | undefined;
  let awayScore: number | undefined;
  const mpScore = upper.match(/(?<![\d/])(\d{1,3})\s*[-:]\s*(\d{1,3})(?![\d/])/);
  if (mpScore && !brRank) {
    const a = Number(mpScore[1]);
    const b = Number(mpScore[2]);
    if (a <= 300 && b <= 300) {
      homeScore = a;
      awayScore = b;
    }
  }

  // Kills: "KILLS 18", "18 KILLS", or K/D/A "18/4/6"
  let kills: number | undefined;
  const killsLabel = upper.match(/(?:KILLS|ELIMINATIONS)\s*[:\-]?\s*(\d{1,3})/) || upper.match(/(\d{1,3})\s*(?:KILLS|ELIMINATIONS)/);
  const kdaMatch = upper.match(/\b(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{1,2})\b/);
  if (killsLabel) kills = Number(killsLabel[1]);
  else if (kdaMatch) kills = Number(kdaMatch[1]);

  const parts: string[] = [];
  if (outcome) parts.push(outcome.toUpperCase());
  if (homeScore !== undefined && awayScore !== undefined) parts.push(`${homeScore} - ${awayScore}`);
  if (placement !== undefined) parts.push(`Rank #${placement}${totalPlayers ? `/${totalPlayers}` : ''}`);
  if (kills !== undefined) parts.push(`${kills} kills`);

  return {
    gameFamily: 'codm',
    homeScore,
    awayScore,
    placement,
    totalPlayers,
    kills,
    outcome,
    summary: parts.length > 0 ? parts.join(' · ') : 'No clear CODM scoreboard metrics detected',
  };
}

function parseBattleRoyale(text: string, family: 'pubg' | 'free_fire'): OcrExtractedScore {
  const upper = text.toUpperCase();
  let placement: number | undefined;
  let totalPlayers: number | undefined;
  let outcome: 'victory' | 'defeat' | undefined;

  if (family === 'pubg' && /CHICKEN\s+DINNER|WINNER\s+WINNER/.test(upper)) {
    placement = 1;
    outcome = 'victory';
  } else if (family === 'free_fire' && /BOOYAH/.test(upper)) {
    placement = 1;
    outcome = 'victory';
  }

  const rankSlash = upper.match(/#?\s*(\d{1,3})\s*\/\s*(\d{2,3})/);
  const rankHash = upper.match(/(?:RANK|POS|PLACEMENT)\s*#?\s*(\d{1,3})\b/) || upper.match(/#\s*(\d{1,2})\b/);
  if (rankSlash) {
    const p = Number(rankSlash[1]);
    const t = Number(rankSlash[2]);
    if (p >= 1 && p <= t && t >= 10 && t <= 120) {
      placement = placement ?? p;
      totalPlayers = t;
    }
  } else if (rankHash && placement === undefined) {
    const p = Number(rankHash[1]);
    if (p >= 1 && p <= 100) placement = p;
  }

  if (placement === 1) outcome = 'victory';

  let kills: number | undefined;
  const killsMatch =
    upper.match(/(?:ELIMINATIONS|FINISHES|KILLS|KILL)\s*[:\-]?\s*(\d{1,2})/) ||
    upper.match(/(\d{1,2})\s*(?:ELIMINATIONS|FINISHES|KILLS)/);
  if (killsMatch) kills = Number(killsMatch[1]);

  let damage: number | undefined;
  const dmgMatch = upper.match(/DAMAGE\s*[:\-]?\s*(\d{2,5})/);
  if (dmgMatch) damage = Number(dmgMatch[1]);

  const parts: string[] = [];
  if (placement !== undefined) {
    const badge = placement === 1 ? (family === 'pubg' ? 'Chicken Dinner (#1)' : 'Booyah (#1)') : `Rank #${placement}`;
    parts.push(`${badge}${totalPlayers ? `/${totalPlayers}` : ''}`);
  }
  if (kills !== undefined) parts.push(`${kills} kills`);
  if (damage !== undefined) parts.push(`${damage} dmg`);

  return {
    gameFamily: family,
    placement,
    totalPlayers,
    kills,
    damage,
    outcome,
    summary: parts.length > 0 ? parts.join(' · ') : `No clear ${family === 'pubg' ? 'PUBG' : 'Free Fire'} metrics detected`,
  };
}

/** Pure, deterministic parser for unit testing and post-OCR extraction. */
export function parseScoreText(rawText: string, gameFamily: OcrGameFamily): OcrExtractedScore {
  const clean = normalizeOcrText(rawText);
  if (!clean) {
    return { gameFamily, summary: 'Empty OCR text' };
  }
  switch (gameFamily) {
    case 'efootball':
      return parseEfootball(clean);
    case 'codm':
      return parseCodm(clean);
    case 'pubg':
      return parseBattleRoyale(clean, 'pubg');
    case 'free_fire':
      return parseBattleRoyale(clean, 'free_fire');
    default: {
      const ef = parseEfootball(clean);
      if (ef.homeScore !== undefined) return { ...ef, gameFamily: 'generic' };
      const br = parseBattleRoyale(clean, 'pubg');
      return { ...br, gameFamily: 'generic' };
    }
  }
}

/**
 * Compare player-reported numbers with OCR-extracted numbers.
 * Low-confidence (< 45%) or empty extractions return 'inconclusive' so legitimate
 * proofs are never falsely rejected; clear disagreements return 'mismatch' and flag for admin review.
 */
export function compareReportedWithOcr(
  reported: ReportedScoreInput,
  ocr: Pick<OcrScanResult, 'confidence' | 'extracted'>
): OcrComparisonResult {
  if (ocr.confidence < 45) {
    return {
      status: 'inconclusive',
      reason: `Low OCR confidence (${Math.round(ocr.confidence)}%) — manual verification recommended.`,
      shouldFlag: false,
    };
  }

  const ext = ocr.extracted;

  // 1v1 scoreline comparison (eFootball / CODM MP)
  if (
    reported.homeScore != null &&
    reported.awayScore != null &&
    ext.homeScore !== undefined &&
    ext.awayScore !== undefined
  ) {
    const exact = reported.homeScore === ext.homeScore && reported.awayScore === ext.awayScore;
    const swapped = reported.homeScore === ext.awayScore && reported.awayScore === ext.homeScore;
    if (exact) {
      return {
        status: 'match',
        reason: `OCR confirms reported score ${ext.homeScore} - ${ext.awayScore} (${Math.round(ocr.confidence)}% confidence).`,
        shouldFlag: false,
      };
    }
    if (swapped) {
      return {
        status: 'mismatch',
        reason: `Score orientation mismatch: reported ${reported.homeScore}-${reported.awayScore}, OCR read ${ext.homeScore}-${ext.awayScore}.`,
        shouldFlag: true,
      };
    }
    return {
      status: 'mismatch',
      reason: `Reported ${reported.homeScore}-${reported.awayScore} disagrees with OCR ${ext.homeScore}-${ext.awayScore}.`,
      shouldFlag: true,
    };
  }

  // Battle Royale placement + kills comparison (PUBG / Free Fire / CODM BR)
  const checks: string[] = [];
  let mismatch = false;

  if (reported.placement != null && ext.placement !== undefined) {
    if (reported.placement !== ext.placement) {
      mismatch = true;
      checks.push(`placement reported #${reported.placement} vs OCR #${ext.placement}`);
    } else {
      checks.push(`placement #${ext.placement} confirmed`);
    }
  }
  if (reported.kills != null && ext.kills !== undefined) {
    if (reported.kills !== ext.kills) {
      mismatch = true;
      checks.push(`kills reported ${reported.kills} vs OCR ${ext.kills}`);
    } else {
      checks.push(`${ext.kills} kills confirmed`);
    }
  }

  if (checks.length > 0) {
    return mismatch
      ? { status: 'mismatch', reason: `OCR mismatch: ${checks.join('; ')}.`, shouldFlag: true }
      : { status: 'match', reason: `OCR verified: ${checks.join(', ')}.`, shouldFlag: false };
  }

  return {
    status: 'inconclusive',
    reason: 'OCR could not extract comparable score fields — proof will be reviewed normally.',
    shouldFlag: false,
  };
}

/**
 * Run client-side OCR in a lazy-loaded Tesseract.js worker.
 * Adds zero bytes to the initial bundle; loads WASM + English traineddata only when invoked.
 */
export async function runScoreOcr(
  image: File | Blob,
  gameFamily: OcrGameFamily,
  onProgress?: (percent: number) => void
): Promise<OcrScanResult> {
  const started = performance.now();
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (onProgress && typeof m.progress === 'number') {
        onProgress(Math.round(m.progress * 100));
      }
    },
  });

  try {
    const { data } = await worker.recognize(image);
    const rawText = (data.text ?? '').trim();
    const confidence = typeof data.confidence === 'number' ? Math.round(data.confidence * 100) / 100 : 0;
    const extracted = parseScoreText(rawText, gameFamily);
    return {
      gameFamily,
      rawText,
      confidence,
      extracted,
      durationMs: Math.round(performance.now() - started),
    };
  } finally {
    await worker.terminate();
  }
}
