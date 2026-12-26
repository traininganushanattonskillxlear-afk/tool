import type { ClassLevel } from '../types/curriculum.ts';
import { SAMPLE_PUBLIC_CLASSES } from './seedData.ts';

/**
 * Ensures Classes 4, 5, 6, 7, 8, and 9 are always available as separate selectable
 * class options alongside any additional custom classes loaded from Firestore.
 */
export function mergeClassesWithDefaults(classes: ClassLevel[]): ClassLevel[] {
  const byId = new Map<string, ClassLevel>();
  const seenGrades = new Set<number>();

  for (const c of classes) {
    byId.set(c.id, c);
    if (typeof c.gradeNumber === 'number') {
      seenGrades.add(c.gradeNumber);
    }
  }

  for (const def of SAMPLE_PUBLIC_CLASSES) {
    if (!byId.has(def.id) && !seenGrades.has(def.gradeNumber)) {
      byId.set(def.id, {
        ...def,
        isActive: true,
      });
      seenGrades.add(def.gradeNumber);
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => (a.gradeNumber || a.orderIndex || 0) - (b.gradeNumber || b.orderIndex || 0)
  );
}

export function getClassDisplayLabel(classId: string | undefined, classes: ClassLevel[]): string {
  if (!classId) return 'Class 4';
  const found = classes.find((c) => c.id === classId);
  if (found) return found.className;
  const fallback = SAMPLE_PUBLIC_CLASSES.find((c) => c.id === classId);
  if (fallback) return fallback.className;
  const m = classId.match(/class[_\-\s]?(\d+)/i);
  if (m) return `Class ${m[1]}`;
  return classId;
}
