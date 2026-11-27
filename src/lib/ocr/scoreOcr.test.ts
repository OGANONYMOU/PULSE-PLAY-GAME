import { describe, it, expect } from 'vitest';
import {
  detectGameFamily,
  parseScoreText,
  compareReportedWithOcr,
} from './scoreOcr';

describe('detectGameFamily', () => {
  it('maps supported mobile game names accurately', () => {
    expect(detectGameFamily('eFootball 2026')).toBe('efootball');
    expect(detectGameFamily('EA FC Mobile')).toBe('efootball');
    expect(detectGameFamily('Call of Duty Mobile')).toBe('codm');
    expect(detectGameFamily('CODM Battle Royale')).toBe('codm');
    expect(detectGameFamily('PUBG Mobile')).toBe('pubg');
    expect(detectGameFamily('Free Fire Max')).toBe('free_fire');
    expect(detectGameFamily('Chess Blitz')).toBe('generic');
  });
});

describe('parseScoreText', () => {
  it('extracts eFootball 1v1 scorelines and ET/Pen markers', () => {
    const res = parseScoreText('FULL TIME\nLAGOS FC  3 - 1  ABUJA UTD\nMatch Complete', 'efootball');
    expect(res.homeScore).toBe(3);
    expect(res.awayScore).toBe(1);
    expect(res.outcome).toBe('victory');
    expect(res.extraTimeOrPens).toBe(false);

    const pen = parseScoreText('AET\n2 : 2\nPEN 4 - 3', 'efootball');
    expect(pen.extraTimeOrPens).toBe(true);
    expect(pen.homeScore).toBe(2);
    expect(pen.awayScore).toBe(2);
  });

  it('extracts CODM MP victory, scoreline, and K/D/A kills', () => {
    const mp = parseScoreText('VICTORY\nHARDPOINT  150 - 112\nK/D/A 24/8/5', 'codm');
    expect(mp.outcome).toBe('victory');
    expect(mp.homeScore).toBe(150);
    expect(mp.awayScore).toBe(112);
    expect(mp.kills).toBe(24);
  });

  it('extracts CODM BR placement and kills', () => {
    const br = parseScoreText('VICTORY\nRANK #1/100\nELIMINATIONS 11', 'codm');
    expect(br.outcome).toBe('victory');
    expect(br.placement).toBe(1);
    expect(br.totalPlayers).toBe(100);
    expect(br.kills).toBe(11);
  });

  it('extracts PUBG Chicken Dinner, kills, and damage', () => {
    const pubg = parseScoreText('WINNER WINNER CHICKEN DINNER!\n#1/100\nFINISHES 9\nDAMAGE 1420', 'pubg');
    expect(pubg.placement).toBe(1);
    expect(pubg.totalPlayers).toBe(100);
    expect(pubg.kills).toBe(9);
    expect(pubg.damage).toBe(1420);
    expect(pubg.outcome).toBe('victory');
  });

  it('extracts Free Fire Booyah and non-1st placement + kills', () => {
    const booyah = parseScoreText('BOOYAH!\nRANK #1/50\nKILLS 13\nDAMAGE 3100', 'free_fire');
    expect(booyah.placement).toBe(1);
    expect(booyah.kills).toBe(13);
    expect(booyah.outcome).toBe('victory');

    const third = parseScoreText('RANK #3/50\nELIMINATIONS 6', 'free_fire');
    expect(third.placement).toBe(3);
    expect(third.kills).toBe(6);
  });
});

describe('compareReportedWithOcr', () => {
  it('confirms matching 1v1 scorelines', () => {
    const extracted = parseScoreText('FT 2 - 1', 'efootball');
    const cmp = compareReportedWithOcr({ homeScore: 2, awayScore: 1 }, { confidence: 88, extracted });
    expect(cmp.status).toBe('match');
    expect(cmp.shouldFlag).toBe(false);
  });

  it('flags mismatched 1v1 scorelines and swapped orientations', () => {
    const extracted = parseScoreText('FT 1 - 3', 'efootball');
    const swapped = compareReportedWithOcr({ homeScore: 3, awayScore: 1 }, { confidence: 91, extracted });
    expect(swapped.status).toBe('mismatch');
    expect(swapped.shouldFlag).toBe(true);
  });

  it('flags mismatched Battle Royale kills or placement', () => {
    const extracted = parseScoreText('RANK #4/100\nKILLS 5', 'pubg');
    const cmp = compareReportedWithOcr({ placement: 1, kills: 5 }, { confidence: 82, extracted });
    expect(cmp.status).toBe('mismatch');
    expect(cmp.shouldFlag).toBe(true);
  });

  it('stays inconclusive (never falsely flags) on low OCR confidence', () => {
    const extracted = parseScoreText('FT 0 - 5', 'efootball');
    const cmp = compareReportedWithOcr({ homeScore: 5, awayScore: 0 }, { confidence: 30, extracted });
    expect(cmp.status).toBe('inconclusive');
    expect(cmp.shouldFlag).toBe(false);
  });
});
