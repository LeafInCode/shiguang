import { BabySex } from '../data/whoGrowthData';

export type UserRole = 'admin' | 'parent' | 'grandparent';

export interface BabyProfile {
  nickname: string;
  fullName?: string;
  birthDate: string; // YYYY-MM-DD
  birthTime?: string; // HH:MM
  avatarDataUrl?: string;
  sex: BabySex;
  bloodType?: string;
  allergies?: string;
  birthWeightKg?: number;
  birthHeightCm?: number;
  birthHeadCm?: number;
  isPremature: boolean;
  gestationalWeeks: number; // e.g., 36 weeks means 4 weeks early vs 40 weeks term
}

export const DEFAULT_BABY_PROFILE: BabyProfile = {
  nickname: '禾禾',
  fullName: '林致禾',
  birthDate: '2026-09-04',
  birthTime: '06:42',
  sex: 'boy',
  bloodType: 'O',
  allergies: '暂无已知过敏',
  birthWeightKg: 3.25,
  birthHeightCm: 50,
  birthHeadCm: 34,
  isPremature: false,
  gestationalWeeks: 39,
};

/**
 * Calculates actual age in days/months and Corrected Age (纠正月龄) for premature babies (<37 weeks).
 */
export function calculateAgeInfo(profile: BabyProfile): {
  actualDays: number;
  actualMonths: number;
  approxMonths: number;
  remainderDays: number;
  correctionDays: number;
  correctedDays: number;
  correctedMonths: number;
} {
  const birth = new Date(`${profile.birthDate}T00:00:00`);
  const now = new Date();
  const actualDays = Math.max(0, Math.floor((now.getTime() - birth.getTime()) / 86400000));
  const actualMonths = Number((actualDays / 30.4375).toFixed(1));
  const approxMonths = Math.floor(actualDays / 30.4375);
  const remainderDays = Math.max(0, Math.round(actualDays - approxMonths * 30.4375));

  const weeksEarly =
    profile.isPremature && profile.gestationalWeeks < 40
      ? Math.max(0, 40 - profile.gestationalWeeks)
      : 0;
  const correctionDays = weeksEarly * 7;
  const correctedDays = Math.max(0, actualDays - correctionDays);
  const correctedMonths = Number((correctedDays / 30.4375).toFixed(1));

  return {
    actualDays,
    actualMonths,
    approxMonths,
    remainderDays,
    correctionDays,
    correctedDays,
    correctedMonths,
  };
}

export interface TrashItem {
  id: string;
  itemType: 'timeline' | 'care' | 'growth' | 'health';
  title: string;
  deletedAt: string;
  deletedByRole: UserRole;
  expiresInDays: number;
  payload: unknown;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  role: UserRole;
  action: string;
  detail: string;
}
