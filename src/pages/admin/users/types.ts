
export const PRIMARY_ADMIN_EMAIL = (import.meta.env.VITE_PRIMARY_ADMIN_EMAIL as string | undefined) ?? '';
export type Role = 'USER' | 'MODERATOR' | 'ADMIN' | 'SUPER_ADMIN';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

export interface UserRiskProfile {
  score: number;
  level: 'low' | 'medium' | 'high' | 'critical';
  factors: RiskFactor[];
  warnings: number;
  mutes: number;
  bans: number;
  lastReviewed: string | null;
  reviewerNotes: string;
}

export interface RiskFactor {
  type: string;
  severity: 'low' | 'medium' | 'high';
  description: string;
}

export interface UserDevice {
  id: string;
  type: 'mobile' | 'desktop' | 'tablet';
  os: string;
  browser: string;
  ip: string;
  location: string;
  lastActive: string;
  isTrusted: boolean;
}

export interface ExtendedUser {
  id: string;
  username: string;
  email: string;
  role: Role;
  isBanned: boolean;
  isMuted: boolean;
  mutedUntil: string | null;
  isSuspended: boolean;
  suspendedUntil: string | null;
  status: 'active' | 'inactive' | 'restricted';
  gamercred: number;
  trustScore: number;
  verified: boolean;
  createdAt: string;
  lastActive: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  bio: string | null;
  location: string | null;
  discordUsername: string | null;
  twitterUsername: string | null;
  tournamentCount: number;
  postCount: number;
  clipCount: number;
  reportCount: number;
  riskProfile: UserRiskProfile;
  devices: UserDevice[];
}

export interface UserFilters {
  role: string;
  status: 'all' | 'active' | 'inactive' | 'banned' | 'muted' | 'suspended';
  riskLevel: 'all' | 'low' | 'medium' | 'high' | 'critical';
  sortBy: 'created_desc' | 'created_asc' | 'last_active' | 'gamercred_high' | 'gamercred_low' | 'risk_high';
  minGamerCred: number;
  maxGamerCred: number;
  verifiedOnly: boolean;
  flaggedOnly: boolean;
  repeatOffenders: boolean;
  withDisputes: boolean;
  lastActiveDays: number;
}

// ═══════════════════════════════════════════════════════════════════════════════
// RISK SCORING UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════

export function calculateRiskLevel(score: number): UserRiskProfile['level'] {
  if (score >= 80) return 'critical';
  if (score >= 60) return 'high';
  if (score >= 30) return 'medium';
  return 'low';
}

export function getRiskColor(level: UserRiskProfile['level']): string {
  switch (level) {
    case 'critical': return 'text-red-500 bg-red-500/10 border-red-500/30';
    case 'high': return 'text-orange-500 bg-orange-500/10 border-orange-500/30';
    case 'medium': return 'text-yellow-500 bg-yellow-500/10 border-yellow-500/30';
    default: return 'text-green-500 bg-green-500/10 border-green-500/30';
  }
}

export function getTrustScoreColor(score: number): string {
  if (score >= 80) return 'text-green-500';
  if (score >= 50) return 'text-yellow-500';
  if (score >= 30) return 'text-orange-500';
  return 'text-red-500';
}

// ═══════════════════════════════════════════════════════════════════════════════
// UI COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

