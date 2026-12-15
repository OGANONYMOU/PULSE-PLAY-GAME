/**
 * Feature flags — safe rollout switches.
 * Toggle via localStorage (Admin → Settings → Feature Flags).
 * Defaults are all-on for new installs.
 */

export const FLAG_KEYS = {
  USE_PARTICIPANT_MODEL : 'ff_use_participant_model',
  USE_EVIDENCE_V1       : 'ff_use_evidence_v1',
  USE_AUDIT_LOG         : 'ff_use_audit_log',
  USE_MATCHES           : 'ff_use_matches',
  USE_DISPUTES          : 'ff_use_disputes',
  USE_CLUBS             : 'ff_use_clubs',
  USE_PULSEPOINTS       : 'ff_use_pulsepoints',
  USE_CLIPS             : 'ff_use_clips',
  USE_LEADERBOARDS      : 'ff_use_leaderboards',
  USE_GAMERCRED         : 'ff_use_gamercred',
  USE_MATCH_ROOM        : 'ff_use_match_room',
  USE_OCR_PROOFS        : 'ff_use_ocr_proofs',
  USE_PLAYER_GUIDANCE   : 'ff_use_player_guidance',
  USE_REWARD_SHOP       : 'ff_use_reward_shop',
  USE_MULTISTAGE        : 'ff_use_multistage',
  USE_SPACES            : 'ff_use_spaces',
  USE_TEAM_INVITES      : 'ff_use_team_invites',
  USE_OVERLAYS          : 'ff_use_overlays',
  USE_SHARE_CARDS       : 'ff_use_share_cards',
  USE_GAMING_IDS        : 'ff_use_gaming_ids',
  USE_WEBHOOKS          : 'ff_use_webhooks',
  USE_PAYSTACK_DEPOSITS : 'ff_use_paystack_deposits',
} as const;

export type FlagKey = typeof FLAG_KEYS[keyof typeof FLAG_KEYS];

const DEFAULTS: Record<FlagKey, boolean> = {
  ff_use_participant_model : true,
  ff_use_evidence_v1       : true,
  ff_use_audit_log         : true,
  ff_use_matches           : true,
  ff_use_disputes          : true,
  ff_use_clubs             : true,
  ff_use_pulsepoints       : true,
  ff_use_clips             : true,
  ff_use_leaderboards      : true,
  ff_use_gamercred         : true,
  ff_use_match_room        : true,
  ff_use_ocr_proofs        : true,
  ff_use_player_guidance   : true,
  ff_use_reward_shop       : true,
  ff_use_multistage        : true,
  ff_use_spaces            : true,
  ff_use_team_invites      : true,
  ff_use_overlays          : true,
  ff_use_share_cards       : true,
  ff_use_gaming_ids        : true,
  ff_use_webhooks          : true,
  ff_use_paystack_deposits : true,
};

export function getFlag(key: FlagKey): boolean {
  // In production, always use compiled defaults — localStorage is not a trusted config source
  if (import.meta.env.PROD) return DEFAULTS[key];
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return DEFAULTS[key];
    return raw === 'true';
  } catch { return DEFAULTS[key]; }
}

export function setFlag(key: FlagKey, value: boolean): void {
  if (import.meta.env.PROD) return;
  try { localStorage.setItem(key, String(value)); } catch { /* noop */ }
}

export function getAllFlags(): Record<FlagKey, boolean> {
  return Object.fromEntries(
    Object.values(FLAG_KEYS).map(k => [k, getFlag(k)])
  ) as Record<FlagKey, boolean>;
}
