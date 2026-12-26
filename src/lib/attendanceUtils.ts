import { INSTITUTION_NAME, getStudentLoginUrl } from './adminUserProvisioning.ts';
import type { AttendanceRecord, AttendanceStatus } from '../types/curriculum.ts';

export interface WeekendPair {
  /** YYYY-MM-DD key identifying the weekend by its Saturday date. */
  key: string;
  saturday: string;
  sunday: string;
  label: string;
}

export interface WeekendSummaryRow {
  key: string;
  label: string;
  saturdayDate: string;
  sundayDate: string;
  saturdayRecord: AttendanceRecord | null;
  sundayRecord: AttendanceRecord | null;
  attendedBoth: boolean;
  attendedAny: boolean;
}

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const WEEKDAYS = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

export function addDays(date: Date, delta: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + delta);
  return next;
}

export function formatReadableDate(iso: string): string {
  const d = parseIsoDate(iso);
  if (!d) return iso;
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatShortDate(iso: string): string {
  const d = parseIsoDate(iso);
  if (!d) return iso;
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
}

export function getDayOfWeekLabel(iso: string): string {
  const d = parseIsoDate(iso);
  if (!d) return '';
  return WEEKDAYS[d.getDay()];
}

export function isSaturdayIso(iso: string): boolean {
  const d = parseIsoDate(iso);
  return Boolean(d && d.getDay() === 6);
}

export function isSundayIso(iso: string): boolean {
  const d = parseIsoDate(iso);
  return Boolean(d && d.getDay() === 0);
}

export function isWeekendIso(iso: string): boolean {
  const d = parseIsoDate(iso);
  if (!d) return false;
  const day = d.getDay();
  return day === 6 || day === 0;
}

/**
 * Returns the Saturday & Sunday pair for the week containing `iso`.
 * - Sunday belongs to the weekend that started the previous day (Saturday).
 * - Saturday belongs to the weekend starting that day.
 * - Mon–Fri maps to that week's upcoming Saturday & Sunday.
 */
export function getWeekendPairForDate(iso: string): WeekendPair {
  const base = parseIsoDate(iso) || new Date();
  const day = base.getDay();
  let sat: Date;
  if (day === 0) {
    sat = addDays(base, -1);
  } else if (day === 6) {
    sat = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  } else {
    sat = addDays(base, 6 - day);
  }
  const sun = addDays(sat, 1);
  const satIso = formatIsoDate(sat);
  const sunIso = formatIsoDate(sun);
  const label =
    sat.getFullYear() === sun.getFullYear() && sat.getMonth() === sun.getMonth()
      ? `${sat.getDate()}–${sun.getDate()} ${SHORT_MONTHS[sat.getMonth()]} ${sat.getFullYear()}`
      : `${formatShortDate(satIso)} – ${formatReadableDate(sunIso)}`;
  return {
    key: satIso,
    saturday: satIso,
    sunday: sunIso,
    label,
  };
}

export function isAttendedStatus(status?: AttendanceStatus | null): boolean {
  return status === 'present' || status === 'late';
}

export function formatAttendanceStatus(status?: AttendanceStatus | null): string {
  if (status === 'present') return 'Attended (Present)';
  if (status === 'late') return 'Attended (Late)';
  if (status === 'absent') return 'Absent';
  if (status === 'excused') return 'Excused';
  return 'Not Marked';
}

export function buildWeeklyWeekendSummary(
  records: AttendanceRecord[],
  options?: { includeCurrentWeek?: boolean; referenceDateIso?: string }
): WeekendSummaryRow[] {
  const includeCurrentWeek = options?.includeCurrentWeek ?? true;
  const refIso = options?.referenceDateIso || formatIsoDate(new Date());

  const byWeek = new Map<
    string,
    {
      pair: WeekendPair;
      saturdayRecord: AttendanceRecord | null;
      sundayRecord: AttendanceRecord | null;
    }
  >();

  const ensureWeek = (iso: string) => {
    const pair = getWeekendPairForDate(iso);
    let bucket = byWeek.get(pair.key);
    if (!bucket) {
      bucket = { pair, saturdayRecord: null, sundayRecord: null };
      byWeek.set(pair.key, bucket);
    }
    return bucket;
  };

  if (includeCurrentWeek) {
    ensureWeek(refIso);
  }

  // Sort oldest -> newest so latest updated record wins if duplicates exist for same date.
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  for (const rec of sorted) {
    if (isSaturdayIso(rec.date)) {
      const bucket = ensureWeek(rec.date);
      bucket.saturdayRecord = rec;
    } else if (isSundayIso(rec.date)) {
      const bucket = ensureWeek(rec.date);
      bucket.sundayRecord = rec;
    }
  }

  return Array.from(byWeek.values())
    .sort((a, b) => b.pair.key.localeCompare(a.pair.key))
    .map(({ pair, saturdayRecord, sundayRecord }) => {
      const satAtt = isAttendedStatus(saturdayRecord?.status);
      const sunAtt = isAttendedStatus(sundayRecord?.status);
      return {
        key: pair.key,
        label: pair.label,
        saturdayDate: pair.saturday,
        sundayDate: pair.sunday,
        saturdayRecord,
        sundayRecord,
        attendedBoth: satAtt && sunAtt,
        attendedAny: satAtt || sunAtt,
      };
    });
}

export function buildWeekendAttendanceWhatsAppMessage(params: {
  studentName: string;
  registerNumber?: string;
  schoolName?: string;
  className?: string;
  saturdayDate: string;
  sundayDate: string;
  saturdayStatus?: AttendanceStatus | null;
  sundayStatus?: AttendanceStatus | null;
  saturdayNote?: string;
  sundayNote?: string;
  portalUrl?: string;
}): string {
  const satLabel = formatReadableDate(params.saturdayDate);
  const sunLabel = formatReadableDate(params.sundayDate);
  const satAtt = isAttendedStatus(params.saturdayStatus);
  const sunAtt = isAttendedStatus(params.sundayStatus);

  let headline: string;
  if (satAtt && sunAtt) {
    headline = `Your son/daughter ${params.studentName} has attended the class on Saturday (${satLabel}) and Sunday (${sunLabel}).`;
  } else if (satAtt && params.sundayStatus === 'absent') {
    headline = `Your son/daughter ${params.studentName} has attended the class on Saturday (${satLabel}) and was absent on Sunday (${sunLabel}).`;
  } else if (satAtt && params.sundayStatus === 'excused') {
    headline = `Your son/daughter ${params.studentName} has attended the class on Saturday (${satLabel}) and was excused on Sunday (${sunLabel}).`;
  } else if (satAtt && !params.sundayStatus) {
    headline = `Your son/daughter ${params.studentName} has attended the class on Saturday (${satLabel}). Sunday (${sunLabel}) attendance is not marked yet.`;
  } else if (params.saturdayStatus === 'absent' && sunAtt) {
    headline = `Your son/daughter ${params.studentName} was absent on Saturday (${satLabel}) and has attended the class on Sunday (${sunLabel}).`;
  } else if (params.saturdayStatus === 'excused' && sunAtt) {
    headline = `Your son/daughter ${params.studentName} was excused on Saturday (${satLabel}) and has attended the class on Sunday (${sunLabel}).`;
  } else if (!params.saturdayStatus && sunAtt) {
    headline = `Your son/daughter ${params.studentName} has attended the class on Sunday (${sunLabel}). Saturday (${satLabel}) attendance is not marked yet.`;
  } else if (params.saturdayStatus === 'absent' && params.sundayStatus === 'absent') {
    headline = `Your son/daughter ${params.studentName} has not attended the class on Saturday (${satLabel}) and Sunday (${sunLabel}).`;
  } else if (!params.saturdayStatus && !params.sundayStatus) {
    headline = `Weekend class attendance details for your son/daughter ${params.studentName} (${satLabel} & ${sunLabel}) are not marked yet.`;
  } else {
    headline = `Weekend class attendance update for your son/daughter ${params.studentName} for Saturday (${satLabel}) and Sunday (${sunLabel}).`;
  }

  const lines = [
    `Hello Parent,`,
    `Institution: ${INSTITUTION_NAME}`,
    '',
    `For your information, we have sent you the weekend class attendance details:`,
    headline,
    '',
    `Student Name: ${params.studentName}`,
  ];
  if (params.registerNumber) lines.push(`Register No: ${params.registerNumber}`);
  if (params.schoolName) lines.push(`School: ${params.schoolName}`);
  if (params.className) lines.push(`Class: ${params.className}`);
  lines.push(`Saturday (${satLabel}): ${formatAttendanceStatus(params.saturdayStatus)}`);
  if (params.saturdayNote) lines.push(`Saturday Note: ${params.saturdayNote}`);
  lines.push(`Sunday (${sunLabel}): ${formatAttendanceStatus(params.sundayStatus)}`);
  if (params.sundayNote) lines.push(`Sunday Note: ${params.sundayNote}`);
  lines.push('');
  lines.push(`Student Portal: ${params.portalUrl || getStudentLoginUrl()}`);
  lines.push(`Thank you,`);
  lines.push(INSTITUTION_NAME);
  return lines.join('\n');
}
