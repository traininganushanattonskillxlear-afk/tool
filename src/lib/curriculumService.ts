import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  AnswerKey,
  Assignment,
  AttendanceRecord,
  AttendanceStatus,
  AuditLog,
  Chapter,
  ClassLevel,
  Lesson,
  LessonVersion,
  PptContent,
  RoleRequest,
  StudentDirectoryEntry,
  StudentProgress,
  Subject,
  Syllabus,
  Topic,
  UserProfile,
  UserRole,
  VideoContent,
  WeeklyWorksheet,
} from '../types/curriculum.ts';
import { auth, db } from './firebase.ts';
import { handleFirestoreError, OperationType } from './firestoreErrors.ts';

function cleanId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function clampStr(val: unknown, maxLen: number): string {
  const str = String(val ?? '');
  if (str.length <= maxLen && str.length * 3 <= maxLen) return str;
  const sliced = str.slice(0, maxLen);
  if (typeof TextEncoder === 'undefined') return sliced;
  const enc = new TextEncoder();
  if (enc.encode(sliced).length <= maxLen) return sliced;
  let bytes = 0;
  let out = '';
  for (const ch of sliced) {
    const chBytes = enc.encode(ch).length;
    if (bytes + chBytes > maxLen) break;
    out += ch;
    bytes += chBytes;
  }
  return out;
}

function estimateJsonBytes(val: unknown): number {
  try {
    const s = JSON.stringify(val);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length;
  } catch {
    return -1;
  }
}

function describeLessonPayload(payload: Record<string, unknown>) {
  const stringLengths: Record<string, number> = {};
  const listLengths: Record<string, number> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (typeof v === 'string') stringLengths[k] = v.length;
    else if (Array.isArray(v)) listLengths[k] = v.length;
  }
  return {
    keys: Object.keys(payload),
    stringLengths,
    listLengths,
    approxBytes: estimateJsonBytes(payload),
    hasPracticalMap: Boolean(
      payload.practicalActivity &&
        typeof payload.practicalActivity === 'object' &&
        !Array.isArray(payload.practicalActivity)
    ),
    hasQualityMap: Boolean(
      payload.qualityReport &&
        typeof payload.qualityReport === 'object' &&
        !Array.isArray(payload.qualityReport)
    ),
    classId: payload.classId,
    subjectId: payload.subjectId,
    chapterId: payload.chapterId,
    status: payload.status,
    dayNumber: payload.dayNumber,
    versionNumber: payload.versionNumber,
  };
}

const LESSON_ALLOWED_KEYS = new Set([
  'syllabusId', 'classId', 'subjectId', 'chapterId', 'chapterName', 'chapterNumber',
  'topicId', 'topicName', 'subtopic', 'dayNumber', 'scheduledDate', 'title',
  'learningObjective', 'hook', 'story', 'thinkingQuestion', 'conceptIntro',
  'definition', 'simplerExplanation', 'detailedExplanation', 'keyFeatures',
  'examples', 'analogy', 'applications', 'misconceptions', 'keyTerms',
  'takeaways', 'recap', 'thinkAboutIt', 'practicalActivity', 'quizQuestions',
  'status', 'pptStatus', 'videoStatus',
  'assignmentStatus', 'versionNumber', 'updatedBy', 'updatedByName',
  'qualityReport', 'createdAt', 'updatedAt',
]);

const LESSON_REQUIRED_KEYS = [
  'classId', 'subjectId', 'chapterId', 'dayNumber', 'title', 'status', 'versionNumber',
];

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function validateLessonPayloadForRules(payload: Record<string, unknown>, docId: string): string[] {
  const issues: string[] = [];
  if (!ID_PATTERN.test(docId)) issues.push(`invalidDocId:${docId.length}`);
  for (const k of LESSON_REQUIRED_KEYS) {
    if (!(k in payload)) issues.push(`missingRequired:${k}`);
  }
  for (const k of Object.keys(payload)) {
    if (!LESSON_ALLOWED_KEYS.has(k)) issues.push(`unexpectedKey:${k}`);
  }
  for (const k of ['classId', 'subjectId', 'chapterId']) {
    if (typeof payload[k] !== 'string' || !ID_PATTERN.test(String(payload[k]))) {
      issues.push(`invalidIdField:${k}`);
    }
  }
  if (typeof payload.dayNumber !== 'number' || !Number.isInteger(payload.dayNumber) || payload.dayNumber < 1 || payload.dayNumber > 1000) {
    issues.push(`invalidInt:dayNumber`);
  }
  if (typeof payload.versionNumber !== 'number' || !Number.isInteger(payload.versionNumber) || payload.versionNumber < 1 || payload.versionNumber > 10000) {
    issues.push(`invalidInt:versionNumber`);
  }
  if (typeof payload.title !== 'string' || payload.title.length < 1 || payload.title.length > 300) {
    issues.push(`invalidTitle:${String(payload.title ?? '').length}`);
  }
  if (!['draft', 'generating', 'ready', 'published', 'updated'].includes(String(payload.status))) {
    issues.push(`invalidStatus:${String(payload.status)}`);
  }
  const maxStrs: Array<[string, number]> = [
    ['syllabusId', 128], ['chapterName', 240], ['topicId', 128], ['topicName', 280],
    ['subtopic', 320], ['scheduledDate', 120], ['learningObjective', 1200],
    ['hook', 3000], ['story', 8000], ['thinkingQuestion', 1500],
    ['conceptIntro', 3000], ['definition', 3000], ['simplerExplanation', 4000],
    ['detailedExplanation', 32000], ['analogy', 4000], ['updatedBy', 128], ['updatedByName', 160],
  ];
  for (const [k, max] of maxStrs) {
    if (k in payload && (typeof payload[k] !== 'string' || String(payload[k]).length > max)) {
      issues.push(`invalidStr:${k}`);
    }
  }
  const maxLists: Array<[string, number]> = [
    ['keyFeatures', 25], ['examples', 25], ['applications', 25], ['misconceptions', 20],
    ['keyTerms', 30], ['takeaways', 25], ['recap', 25], ['thinkAboutIt', 15], ['quizQuestions', 20],
  ];
  for (const [k, max] of maxLists) {
    if (k in payload && (!Array.isArray(payload[k]) || (payload[k] as unknown[]).length > max)) {
      issues.push(`invalidList:${k}`);
    }
  }
  if ('chapterNumber' in payload && (typeof payload.chapterNumber !== 'number' || !Number.isInteger(payload.chapterNumber) || payload.chapterNumber < 1 || payload.chapterNumber > 500)) {
    issues.push(`invalidInt:chapterNumber`);
  }
  for (const k of ['pptStatus', 'videoStatus', 'assignmentStatus']) {
    if (k in payload && payload[k] !== 'pending' && payload[k] !== 'ready') {
      issues.push(`invalidFlag:${k}:${String(payload[k])}`);
    }
  }
  for (const k of ['practicalActivity', 'qualityReport']) {
    if (k in payload && (!payload[k] || typeof payload[k] !== 'object' || Array.isArray(payload[k]))) {
      issues.push(`invalidMap:${k}`);
    }
  }
  const approxBytes = estimateJsonBytes(payload);
  if (approxBytes > 950000) issues.push(`payloadTooLarge:${approxBytes}`);
  return issues;
}

function toPlainJson<T>(val: T): T {
  try {
    return JSON.parse(JSON.stringify(val)) as T;
  } catch {
    return val;
  }
}

async function refreshAuthTokenClaims(): Promise<{
  tokenEmailVerified: boolean;
  tokenHasEmail: boolean;
  emailLowerMatchesBootstrap: boolean;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { tokenEmailVerified: false, tokenHasEmail: false, emailLowerMatchesBootstrap: false };
  }
  await user.reload().catch(() => undefined);
  await user.getIdToken(true).catch(() => undefined);
  const tokenResult = await user.getIdTokenResult().catch(() => null);
  const claims = tokenResult?.claims ?? {};
  const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
  return {
    tokenEmailVerified: claims.email_verified === true,
    tokenHasEmail: email.length > 0,
    emailLowerMatchesBootstrap:
      email === 'traininganushanattonskillxlear@gmail.com' || email === 'juniornattonskillx@gmail.com',
  };
}

function clampInt(val: unknown, minVal: number, maxVal: number, fallback: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(minVal, Math.min(maxVal, n));
}

function sanitizeDocId(val: unknown, maxLen = 128): string {
  const cleaned = String(val ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned;
}

function clampArray<T>(val: unknown, maxLen: number): T[] {
  return Array.isArray(val) ? (val.slice(0, maxLen) as T[]) : [];
}

function isFirestoreTimestampLike(val: unknown): boolean {
  return Boolean(
    val &&
      typeof val === 'object' &&
      typeof (val as { toDate?: unknown }).toDate === 'function'
  );
}

function deepStripUndefined<T>(val: T): T {
  if (val === undefined || val === null) return val;
  if (typeof val === 'number') {
    return (Number.isFinite(val) ? val : 0) as unknown as T;
  }
  if (val instanceof Date || isFirestoreTimestampLike(val)) {
    return val;
  }
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => deepStripUndefined(item)) as unknown as T;
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = deepStripUndefined(v);
      }
    }
    return out as T;
  }
  return val;
}

function sanitizeLessonPayload(
  data: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    classId: sanitizeDocId(data.classId),
    subjectId: sanitizeDocId(data.subjectId),
    chapterId: sanitizeDocId(data.chapterId),
    dayNumber: clampInt(data.dayNumber, 1, 1000, 1),
    title: clampStr(data.title || 'Untitled Lesson', 300) || 'Untitled Lesson',
    status: ['draft', 'generating', 'ready', 'published', 'updated'].includes(String(data.status))
      ? String(data.status)
      : 'draft',
    versionNumber: clampInt(data.versionNumber, 1, 10000, 1),
  };

  const optIds: Array<[string, number]> = [
    ['syllabusId', 128],
    ['topicId', 128],
    ['updatedBy', 128],
  ];
  for (const [k, max] of optIds) {
    if (typeof data[k] === 'string' && data[k]) {
      const cleaned = sanitizeDocId(data[k], max);
      if (cleaned) out[k] = cleaned;
    }
  }

  const optStrings: Array<[string, number]> = [
    ['chapterName', 240],
    ['topicName', 280],
    ['subtopic', 320],
    ['scheduledDate', 120],
    ['learningObjective', 1200],
    ['hook', 3000],
    ['story', 8000],
    ['thinkingQuestion', 1500],
    ['conceptIntro', 3000],
    ['definition', 3000],
    ['simplerExplanation', 4000],
    ['detailedExplanation', 32000],
    ['analogy', 4000],
    ['updatedByName', 160],
  ];
  for (const [k, max] of optStrings) {
    if (data[k] !== undefined && data[k] !== null) {
      out[k] = clampStr(data[k], max);
    }
  }

  if (data.chapterNumber !== undefined && data.chapterNumber !== null) {
    out.chapterNumber = clampInt(data.chapterNumber, 1, 500, 1);
  }

  const optLists: Array<[string, number]> = [
    ['keyFeatures', 25],
    ['examples', 25],
    ['applications', 25],
    ['misconceptions', 20],
    ['keyTerms', 30],
    ['takeaways', 25],
    ['recap', 25],
    ['thinkAboutIt', 15],
    ['quizQuestions', 20],
  ];
  for (const [k, max] of optLists) {
    if (Array.isArray(data[k])) {
      out[k] = toPlainJson(deepStripUndefined(clampArray(data[k], max)));
    }
  }

  if (data.practicalActivity && typeof data.practicalActivity === 'object' && !Array.isArray(data.practicalActivity)) {
    out.practicalActivity = toPlainJson(deepStripUndefined(data.practicalActivity));
  }
  if (data.qualityReport && typeof data.qualityReport === 'object' && !Array.isArray(data.qualityReport)) {
    out.qualityReport = toPlainJson(deepStripUndefined(data.qualityReport));
  }

  for (const k of ['pptStatus', 'videoStatus', 'assignmentStatus']) {
    if (data[k] === 'pending' || data[k] === 'ready') {
      out[k] = data[k];
    }
  }

  if (!out.classId) out.classId = 'class_4';
  if (!out.subjectId) out.subjectId = 'subj_ai';
  if (!out.chapterId) out.chapterId = 'chap_1';

  return out;
}

function sanitizePptPayload(lessonId: string, data: Record<string, unknown>) {
  const cleanLessonId = sanitizeDocId(lessonId) || sanitizeDocId(data.lessonId);
  const rawSlides = clampArray(data.slides, 24)
    .map((item) => (item && typeof item === 'object' && !Array.isArray(item) ? deepStripUndefined(item) : null))
    .filter((item): item is Record<string, unknown> => Boolean(item));
  return {
    lessonId: cleanLessonId,
    classId: sanitizeDocId(data.classId) || 'class_4',
    status: ['ready', 'published', 'draft'].includes(String(data.status))
      ? (String(data.status) as PptContent['status'])
      : 'ready',
    slides: rawSlides,
  };
}

function sanitizeVideoPayload(lessonId: string, data: Record<string, unknown>) {
  const cleanLessonId = sanitizeDocId(lessonId) || sanitizeDocId(data.lessonId);
  const rawScenes = clampArray(data.scenes, 24)
    .map((item) => (item && typeof item === 'object' && !Array.isArray(item) ? deepStripUndefined(item) : null))
    .filter((item): item is Record<string, unknown> => Boolean(item));
  const out: Record<string, unknown> = {
    lessonId: cleanLessonId,
    classId: sanitizeDocId(data.classId) || 'class_4',
    durationMinutes: Number.isFinite(Number(data.durationMinutes)) ? Number(data.durationMinutes) : 3,
    status: ['ready', 'published', 'draft'].includes(String(data.status))
      ? String(data.status)
      : 'ready',
    scenes: rawScenes,
  };
  if (data.voiceoverTone !== undefined && data.voiceoverTone !== null) {
    out.voiceoverTone = clampStr(data.voiceoverTone, 120);
  }
  return out;
}

function sanitizeAssignmentTier(raw: unknown, defaultStdRange: string) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const tier = raw as Record<string, unknown>;
  return {
    difficulty: clampStr(tier.difficulty || defaultStdRange, 120),
    stdRange: clampStr(tier.stdRange || defaultStdRange, 40),
    remember: deepStripUndefined(clampArray(tier.remember, 10)),
    understand: deepStripUndefined(clampArray(tier.understand, 10)),
    apply: deepStripUndefined(clampArray(tier.apply, 10)),
    think: deepStripUndefined(clampArray(tier.think, 10)),
    creativeActivity:
      tier.creativeActivity && typeof tier.creativeActivity === 'object' && !Array.isArray(tier.creativeActivity)
        ? deepStripUndefined(tier.creativeActivity)
        : {},
  };
}

function sanitizeAssignmentPayload(lessonId: string, data: Record<string, unknown>) {
  const cleanLessonId = sanitizeDocId(lessonId) || sanitizeDocId(data.lessonId);
  const junior = sanitizeAssignmentTier(data.junior, 'Std 4–6');
  const senior = sanitizeAssignmentTier(data.senior, 'Std 7–10');
  const rawLevel = String(data.level || '');
  const out: Record<string, unknown> = {
    lessonId: cleanLessonId,
    classId: sanitizeDocId(data.classId) || 'class_4',
    status: ['ready', 'published', 'draft'].includes(String(data.status))
      ? String(data.status)
      : 'ready',
    difficulty: clampStr(data.difficulty || 'Moderate', 120),
    remember: deepStripUndefined(clampArray(data.remember, 10)),
    understand: deepStripUndefined(clampArray(data.understand, 10)),
    apply: deepStripUndefined(clampArray(data.apply, 10)),
    think: deepStripUndefined(clampArray(data.think, 10)),
    creativeActivity:
      data.creativeActivity && typeof data.creativeActivity === 'object' && !Array.isArray(data.creativeActivity)
        ? deepStripUndefined(data.creativeActivity)
        : {},
  };
  if (['junior', 'senior', 'both'].includes(rawLevel)) {
    out.level = rawLevel;
  } else if (junior && senior) {
    out.level = 'both';
  }
  if (junior) out.junior = junior;
  if (senior) out.senior = senior;
  return out as { lessonId: string; [key: string]: unknown };
}

function sanitizeAnswerKeyPayload(lessonId: string, data: Record<string, unknown>) {
  const cleanLessonId = sanitizeDocId(lessonId) || sanitizeDocId(data.lessonId);
  const out: Record<string, unknown> = {
    lessonId: cleanLessonId,
    answers: deepStripUndefined(clampArray(data.answers, 30)),
  };
  if (data.gradingNotes !== undefined && data.gradingNotes !== null) {
    out.gradingNotes = clampStr(data.gradingNotes, 2000);
  }
  if (Array.isArray(data.juniorAnswers) && data.juniorAnswers.length > 0) {
    out.juniorAnswers = deepStripUndefined(clampArray(data.juniorAnswers, 30));
  }
  if (data.juniorGradingNotes !== undefined && data.juniorGradingNotes !== null && String(data.juniorGradingNotes).trim()) {
    out.juniorGradingNotes = clampStr(data.juniorGradingNotes, 2000);
  }
  if (Array.isArray(data.seniorAnswers) && data.seniorAnswers.length > 0) {
    out.seniorAnswers = deepStripUndefined(clampArray(data.seniorAnswers, 30));
  }
  if (data.seniorGradingNotes !== undefined && data.seniorGradingNotes !== null && String(data.seniorGradingNotes).trim()) {
    out.seniorGradingNotes = clampStr(data.seniorGradingNotes, 2000);
  }
  return out;
}

function sanitizeWeeklyWorksheetPayload(
  lessonId: string,
  classId: string,
  status: 'ready' | 'published' | 'draft',
  data: Record<string, unknown>
) {
  const cleanLessonId = sanitizeDocId(lessonId) || sanitizeDocId(data.lessonId);
  const out: Record<string, unknown> = {
    lessonId: cleanLessonId,
    classId: sanitizeDocId(classId || data.classId) || 'class_4',
    status: ['ready', 'published', 'draft'].includes(status) ? status : 'ready',
    title: clampStr(data.title || 'Sunday Weekly Worksheet', 240) || 'Sunday Weekly Worksheet',
    weekLabel: clampStr(data.weekLabel || 'Weekly Assignment', 160),
    totalMarks: clampInt(data.totalMarks, 0, 500, 20),
    mcqs: deepStripUndefined(clampArray(data.mcqs, 30)),
    fillInTheBlanks: deepStripUndefined(clampArray(data.fillInTheBlanks, 30)),
    trueFalse: deepStripUndefined(clampArray(data.trueFalse, 30)),
    matchFollowing: deepStripUndefined(clampArray(data.matchFollowing, 20)),
    shortQuestions: deepStripUndefined(clampArray(data.shortQuestions, 20)),
    applicationQuestions: deepStripUndefined(clampArray(data.applicationQuestions, 20)),
  };
  if (Array.isArray(data.topicsCovered)) {
    out.topicsCovered = clampArray(data.topicsCovered, 20).map((t) => clampStr(t, 160));
  }
  if (data.instructions !== undefined && data.instructions !== null) {
    out.instructions = clampStr(data.instructions, 1200);
  }
  if (Array.isArray(data.wordBank)) {
    out.wordBank = clampArray(data.wordBank, 40).map((w) => clampStr(w, 80));
  }
  return out;
}

// ------------------------------------------------------------------
// Users & Roles
// ------------------------------------------------------------------
export async function upsertUserProfile(params: {
  uid: string;
  name: string;
  email: string;
  isBootstrapSuperAdmin: boolean;
  preferredClassId?: string;
}): Promise<UserProfile> {
  const ref = doc(db, 'users', params.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      if (params.isBootstrapSuperAdmin && data.role !== 'super_admin') {
        try {
          await updateDoc(ref, {
            role: 'super_admin',
            updatedAt: serverTimestamp(),
          });
          return { ...data, role: 'super_admin' };
        } catch {
          return { ...data, role: 'super_admin' };
        }
      }
      return data;
    }
    const cleanClassId = params.preferredClassId
      ? sanitizeDocId(params.preferredClassId, 64)
      : 'class_4';
    const profile: UserProfile = {
      uid: params.uid,
      name: params.name.slice(0, 120) || 'Learner',
      email: params.email.slice(0, 200),
      role: params.isBootstrapSuperAdmin ? 'super_admin' : 'student',
      classId: cleanClassId || 'class_4',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function updateUserProfile(uid: string, patch: { name?: string; classId?: string }) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateUser(
  uid: string,
  patch: { name?: string; role?: UserRole; classId?: string; status?: 'active' | 'inactive' }
) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAllUsers(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(150)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

// ------------------------------------------------------------------
// Classes & Subjects
// ------------------------------------------------------------------
export async function fetchClasses(isStaff: boolean): Promise<ClassLevel[]> {
  try {
    const q = isStaff
      ? query(collection(db, 'classes'), limit(50))
      : query(collection(db, 'classes'), where('isActive', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ClassLevel, 'id'>) }))
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'classes');
  }
}

export async function saveClassLevel(data: Omit<ClassLevel, 'id' | 'createdAt' | 'updatedAt'>, existingId?: string) {
  const id = existingId || cleanId('class');
  const ref = doc(db, 'classes', id);
  const payload: Record<string, unknown> = {
    className: clampStr(data.className || 'Class', 60) || 'Class',
    gradeNumber: clampInt(data.gradeNumber, 1, 12, 4),
    difficultyTier: clampStr(data.difficultyTier || 'Curriculum Track', 80),
    isActive: Boolean(data.isActive),
    orderIndex: clampInt(data.orderIndex, 0, 100, 0),
    updatedAt: serverTimestamp(),
  };
  if (data.ageRange !== undefined) payload.ageRange = clampStr(data.ageRange, 40);
  if (data.description !== undefined) payload.description = clampStr(data.description, 400);
  try {
    if (existingId) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${id}`);
  }
}

export async function deleteClassLevel(id: string) {
  try {
    await deleteDoc(doc(db, 'classes', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `classes/${id}`);
  }
}

export async function fetchSubjects(isStaff: boolean, classId?: string): Promise<Subject[]> {
  try {
    const constraints = [];
    if (!isStaff) constraints.push(where('isActive', '==', true));
    if (classId) constraints.push(where('classId', '==', classId));
    constraints.push(limit(150));
    const snap = await getDocs(query(collection(db, 'subjects'), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }))
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'subjects');
  }
}

export async function saveSubject(data: Omit<Subject, 'id' | 'createdAt' | 'updatedAt'>, existingId?: string) {
  const id = existingId || cleanId('subj');
  const ref = doc(db, 'subjects', id);
  const payload: Record<string, unknown> = {
    subjectName: clampStr(data.subjectName || 'Subject', 100) || 'Subject',
    classId: sanitizeDocId(data.classId),
    isActive: Boolean(data.isActive),
    orderIndex: clampInt(data.orderIndex, 0, 500, 0),
    updatedAt: serverTimestamp(),
  };
  if (data.code !== undefined) payload.code = clampStr(data.code, 24);
  if (data.description !== undefined) payload.description = clampStr(data.description, 400);
  try {
    if (existingId) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subjects/${id}`);
  }
}

export async function deleteSubject(id: string) {
  try {
    await deleteDoc(doc(db, 'subjects', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `subjects/${id}`);
  }
}

// ------------------------------------------------------------------
// Syllabi, Chapters, Topics
// ------------------------------------------------------------------
export async function fetchSyllabi(): Promise<Syllabus[]> {
  try {
    const snap = await getDocs(query(collection(db, 'syllabi'), limit(80)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Syllabus, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'syllabi');
  }
}

export async function createSyllabusRecord(data: Omit<Syllabus, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = cleanId('syl');
  const payload: Record<string, unknown> = {
    classId: sanitizeDocId(data.classId),
    subjectId: sanitizeDocId(data.subjectId),
    academicYear: clampStr(data.academicYear || '2026-27', 32),
    fileName: clampStr(data.fileName || 'syllabus', 200) || 'syllabus',
    fileType: clampStr(data.fileType || 'PDF', 32),
    uploadedBy: clampStr(data.uploadedBy, 128),
    status: ['analyzed', 'draft', 'archived'].includes(data.status) ? data.status : 'analyzed',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (data.board !== undefined) payload.board = clampStr(data.board, 80);
  if (data.extractedSummary !== undefined) payload.extractedSummary = clampStr(data.extractedSummary, 5000);
  if (data.extractedContent !== undefined) payload.extractedContent = clampStr(data.extractedContent, 60000);
  if (data.totalChapters !== undefined) payload.totalChapters = clampInt(data.totalChapters, 0, 200, 0);
  if (data.totalTopics !== undefined) payload.totalTopics = clampInt(data.totalTopics, 0, 1000, 0);
  if (data.totalDays !== undefined) payload.totalDays = clampInt(data.totalDays, 0, 365, 0);
  if (data.teachingHoursPerWeek !== undefined) {
    payload.teachingHoursPerWeek = clampInt(data.teachingHoursPerWeek, 0, 40, 4);
  }
  try {
    await setDoc(doc(db, 'syllabi', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `syllabi/${id}`);
  }
}

export async function deleteSyllabusRecord(id: string) {
  try {
    await deleteDoc(doc(db, 'syllabi', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `syllabi/${id}`);
  }
}

export async function fetchChapters(isStaff: boolean, subjectId?: string): Promise<Chapter[]> {
  try {
    const constraints = [];
    if (!isStaff) constraints.push(where('isActive', '==', true));
    if (subjectId) constraints.push(where('subjectId', '==', subjectId));
    constraints.push(limit(200));
    const snap = await getDocs(query(collection(db, 'chapters'), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Chapter, 'id'>) }))
      .sort((a, b) => (a.orderIndex ?? a.chapterNumber) - (b.orderIndex ?? b.chapterNumber));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'chapters');
  }
}

export async function saveChapter(data: Omit<Chapter, 'id' | 'createdAt' | 'updatedAt'>, existingId?: string) {
  const id = existingId || cleanId('chap');
  const ref = doc(db, 'chapters', id);
  const payload: Record<string, unknown> = {
    syllabusId: sanitizeDocId(data.syllabusId),
    classId: sanitizeDocId(data.classId),
    subjectId: sanitizeDocId(data.subjectId),
    chapterNumber: clampInt(data.chapterNumber, 1, 200, 1),
    chapterName: clampStr(data.chapterName || 'Chapter', 180) || 'Chapter',
    orderIndex: clampInt(data.orderIndex, 0, 500, 0),
    isActive: Boolean(data.isActive),
    updatedAt: serverTimestamp(),
  };
  if (data.description !== undefined) payload.description = clampStr(data.description, 1000);
  if (data.learningObjectives !== undefined) payload.learningObjectives = clampArray(data.learningObjectives, 20);
  if (data.expectedOutcomes !== undefined) payload.expectedOutcomes = clampArray(data.expectedOutcomes, 20);
  if (data.prerequisites !== undefined) payload.prerequisites = clampStr(data.prerequisites, 400);
  if (data.difficulty !== undefined) payload.difficulty = clampStr(data.difficulty, 40);
  if (data.estimatedDays !== undefined) payload.estimatedDays = clampInt(data.estimatedDays, 1, 120, 1);
  try {
    if (existingId) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `chapters/${id}`);
  }
}

export async function deleteChapter(id: string) {
  try {
    await deleteDoc(doc(db, 'chapters', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `chapters/${id}`);
  }
}

export async function fetchTopics(isStaff: boolean, chapterId?: string): Promise<Topic[]> {
  try {
    const constraints = [];
    if (!isStaff) constraints.push(where('isActive', '==', true));
    if (chapterId) constraints.push(where('chapterId', '==', chapterId));
    constraints.push(limit(300));
    const snap = await getDocs(query(collection(db, 'topics'), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Topic, 'id'>) }))
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'topics');
  }
}

export async function saveTopic(data: Omit<Topic, 'id' | 'createdAt' | 'updatedAt'>, existingId?: string) {
  const id = existingId || cleanId('top');
  const ref = doc(db, 'topics', id);
  const cleanSubtopics = clampArray(data.subtopics, 25).map((s) => String(s ?? ''));
  const payload: Record<string, unknown> = {
    chapterId: sanitizeDocId(data.chapterId),
    syllabusId: sanitizeDocId(data.syllabusId),
    classId: sanitizeDocId(data.classId),
    subjectId: sanitizeDocId(data.subjectId),
    topicName: clampStr(data.topicName || 'Topic', 200) || 'Topic',
    subtopics: cleanSubtopics,
    orderIndex: clampInt(data.orderIndex, 0, 500, 0),
    isActive: Boolean(data.isActive),
    updatedAt: serverTimestamp(),
  };
  try {
    if (existingId) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `topics/${id}`);
  }
}

// ------------------------------------------------------------------
// Lessons & Versions
// ------------------------------------------------------------------
export async function fetchLessons(isStaff: boolean, filters?: { classId?: string; subjectId?: string }): Promise<Lesson[]> {
  try {
    const constraints = [];
    if (!isStaff) constraints.push(where('status', '==', 'published'));
    if (filters?.classId) constraints.push(where('classId', '==', filters.classId));
    if (filters?.subjectId) constraints.push(where('subjectId', '==', filters.subjectId));
    constraints.push(limit(250));
    const snap = await getDocs(query(collection(db, 'lessons'), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Lesson, 'id'>) }))
      .sort((a, b) => a.dayNumber - b.dayNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'lessons');
  }
}

export async function saveLesson(
  data: Partial<Omit<Lesson, 'id' | 'createdAt' | 'updatedAt'>> & {
    classId: string;
    subjectId: string;
    chapterId: string;
    dayNumber: number;
    title: string;
    status: Lesson['status'];
    versionNumber: number;
  },
  existingId?: string,
  versionMeta?: { label: string; authorId: string; authorName: string }
): Promise<string> {
  const id = sanitizeDocId(existingId || cleanId('les')) || cleanId('les');
  const ref = doc(db, 'lessons', id);
  const sanitized = sanitizeLessonPayload(data as unknown as Record<string, unknown>);
  const currentPath = `lessons/${id}`;
  let step = existingId ? 'updateDoc' : 'create_setDoc';
  let diagPayload: Record<string, unknown> = sanitized;
  let tokenDiag: Awaited<ReturnType<typeof refreshAuthTokenClaims>> | null = null;
  let docExists: boolean | null = null;
  try {
    if (existingId) {
      try {
        await updateDoc(ref, {
          ...sanitized,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr) {
        const errCode = (updateErr as { code?: string } | null)?.code;
        if (errCode !== 'permission-denied' && errCode !== 'not-found') throw updateErr;
        // Refresh JWT token first in case the cached session claim was stale
        if (errCode === 'permission-denied') {
          tokenDiag = await refreshAuthTokenClaims();
        }
        // Self-heal missing or legacy lesson docs that may hold stray keys or invalid createdAt
        console.warn('[saveLesson] Falling back to self-heal setDoc', {
          lessonId: id,
          errCode,
          tokenDiag,
          patch: describeLessonPayload(sanitized),
        });
        step = 'self_heal_getDoc';
        const snap = await getDoc(ref);
        docExists = snap.exists();
        if (!snap.exists()) {
          step = 'self_heal_create_setDoc';
          await setDoc(ref, {
            ...sanitized,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingData = snap.data() as Record<string, unknown>;
          const cleanMerged = sanitizeLessonPayload({ ...existingData, ...sanitized });
          diagPayload = cleanMerged;
          const hadTimestamp = isFirestoreTimestampLike(existingData.createdAt);
          const preservedCreatedAt = hadTimestamp ? existingData.createdAt : serverTimestamp();
          step = 'self_heal_merge_setDoc';
          try {
            await setDoc(ref, {
              ...cleanMerged,
              createdAt: preservedCreatedAt,
              updatedAt: serverTimestamp(),
            });
          } catch (healErr) {
            const healCode = (healErr as { code?: string } | null)?.code;
            if (healCode !== 'permission-denied' || !hadTimestamp) throw healErr;
            // Final self-heal 1: refresh createdAt to serverTimestamp if legacy timestamp failed equality
            console.warn('[saveLesson] Retrying self-heal setDoc with fresh createdAt', {
              lessonId: id,
              healCode,
              tokenDiag,
            });
            step = 'self_heal_fresh_createdAt_setDoc';
            try {
              await setDoc(ref, {
                ...cleanMerged,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } catch (freshErr) {
              const freshCode = (freshErr as { code?: string } | null)?.code;
              if (freshCode !== 'permission-denied') throw freshErr;
              // Final self-heal 2: write only the sanitized incoming payload without any legacy fields
              step = 'self_heal_sanitized_only_setDoc';
              diagPayload = sanitized;
              await setDoc(ref, {
                ...sanitized,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
      }
    } else {
      try {
        await setDoc(ref, {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (createErr) {
        const errCode = (createErr as { code?: string } | null)?.code;
        if (errCode !== 'permission-denied') throw createErr;
        tokenDiag = await refreshAuthTokenClaims();
        step = 'create_retry_after_token_refresh';
        await setDoc(ref, {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    if (versionMeta) {
      try {
        const verId = cleanId('ver');
        await setDoc(doc(db, 'lessons', id, 'versions', verId), {
          lessonId: id,
          versionNumber: clampInt(sanitized.versionNumber, 1, 10000, 1),
          label: clampStr(versionMeta.label, 160),
          authorId: sanitizeDocId(versionMeta.authorId),
          authorName: clampStr(versionMeta.authorName, 160),
          title: clampStr(sanitized.title, 300),
          definition: clampStr(sanitized.definition, 3000),
          hook: clampStr(sanitized.hook, 3000),
          story: clampStr(sanitized.story, 8000),
          detailedExplanation: clampStr(sanitized.detailedExplanation, 32000),
          createdAt: serverTimestamp(),
        });
      } catch (verErr) {
        console.warn('[saveLesson] Version snapshot skipped:', verErr);
      }
    }
    return id;
  } catch (error) {
    if (!tokenDiag) {
      tokenDiag = await refreshAuthTokenClaims().catch(() => null);
    }
    let userDocRole: string | null = null;
    if (auth.currentUser) {
      try {
        const uSnap = await getDoc(doc(db, 'users', auth.currentUser.uid));
        userDocRole = uSnap.exists() ? String((uSnap.data() as { role?: unknown }).role ?? 'missing') : 'doc_missing';
      } catch {
        userDocRole = 'read_error';
      }
    }
    const ruleFailures = validateLessonPayloadForRules(diagPayload, id);
    console.warn('[saveLesson] Write failed', {
      lessonId: id,
      step,
      docExists,
      tokenDiag,
      userDocRole,
      ruleFailures,
      code: (error as { code?: string } | null)?.code,
      message: error instanceof Error ? error.message : String(error),
      payload: describeLessonPayload(diagPayload),
    });
    handleFirestoreError(error, OperationType.WRITE, currentPath, {
      step,
      docExists,
      userDocRole,
      tokenEmailVerified: tokenDiag?.tokenEmailVerified ?? null,
      tokenHasEmail: tokenDiag?.tokenHasEmail ?? null,
      emailLowerMatchesBootstrap: tokenDiag?.emailLowerMatchesBootstrap ?? null,
      ruleFailures,
      approxBytes: estimateJsonBytes(diagPayload),
      payloadKeys: Object.keys(diagPayload),
    });
  }
}

export async function deleteLesson(id: string) {
  try {
    await deleteDoc(doc(db, 'lessons', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `lessons/${id}`);
  }
}

export async function fetchLessonVersions(lessonId: string): Promise<LessonVersion[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'lessons', lessonId, 'versions'), orderBy('versionNumber', 'desc'), limit(20))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LessonVersion, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `lessons/${lessonId}/versions`);
  }
}

// ------------------------------------------------------------------
// Paired Assets: PPT, Video Script, Assignment, Answer Key
// ------------------------------------------------------------------
export async function fetchPptContent(lessonId: string): Promise<PptContent | null> {
  try {
    const snap = await getDoc(doc(db, 'ppt_content', lessonId));
    return snap.exists() ? (snap.data() as PptContent) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `ppt_content/${lessonId}`);
  }
}

export async function savePptContent(data: Omit<PptContent, 'updatedAt'>) {
  const payload = sanitizePptPayload(data.lessonId, data as unknown as Record<string, unknown>);
  const approxBytes = estimateJsonBytes(payload);
  if (approxBytes > 920000) {
    throw new Error(
      'This PPT deck is too large for cloud sync because of large uploaded slide images. Use smaller images or switch a slide to a built-in cartoon illustration.'
    );
  }
  try {
    await setDoc(doc(db, 'ppt_content', payload.lessonId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ppt_content/${payload.lessonId}`);
  }
}

export async function fetchVideoContent(lessonId: string): Promise<VideoContent | null> {
  try {
    const snap = await getDoc(doc(db, 'video_content', lessonId));
    return snap.exists() ? (snap.data() as VideoContent) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `video_content/${lessonId}`);
  }
}

export async function saveVideoContent(data: Omit<VideoContent, 'updatedAt'>) {
  const payload = sanitizeVideoPayload(data.lessonId, data as unknown as Record<string, unknown>);
  const lessonId = String(payload.lessonId);
  try {
    await setDoc(doc(db, 'video_content', lessonId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `video_content/${lessonId}`);
  }
}

export async function fetchAssignment(lessonId: string): Promise<Assignment | null> {
  try {
    const snap = await getDoc(doc(db, 'assignments', lessonId));
    return snap.exists() ? (snap.data() as Assignment) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `assignments/${lessonId}`);
  }
}

export async function saveAssignment(data: Omit<Assignment, 'updatedAt'>) {
  const payload = sanitizeAssignmentPayload(data.lessonId, data as unknown as Record<string, unknown>);
  try {
    await setDoc(doc(db, 'assignments', payload.lessonId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `assignments/${payload.lessonId}`);
  }
}

export async function fetchAnswerKey(lessonId: string): Promise<AnswerKey | null> {
  try {
    const snap = await getDoc(doc(db, 'answer_keys', lessonId));
    return snap.exists() ? (snap.data() as AnswerKey) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `answer_keys/${lessonId}`);
  }
}

export async function saveAnswerKey(data: Omit<AnswerKey, 'updatedAt'>) {
  const payload = sanitizeAnswerKeyPayload(data.lessonId, data as unknown as Record<string, unknown>);
  const lessonId = String(payload.lessonId);
  try {
    await setDoc(doc(db, 'answer_keys', lessonId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `answer_keys/${lessonId}`);
  }
}

export async function fetchWeeklyWorksheet(lessonId: string): Promise<WeeklyWorksheet | null> {
  const cleanIdVal = sanitizeDocId(lessonId);
  if (!cleanIdVal) return null;
  try {
    const snap = await getDoc(doc(db, 'weekly_worksheets', cleanIdVal));
    return snap.exists() ? (snap.data() as WeeklyWorksheet) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `weekly_worksheets/${cleanIdVal}`);
  }
}

export async function saveWeeklyWorksheet(params: {
  lessonId: string;
  classId: string;
  status: 'ready' | 'published' | 'draft';
  worksheet: WeeklyWorksheet;
}) {
  const payload = sanitizeWeeklyWorksheetPayload(
    params.lessonId,
    params.classId,
    params.status,
    params.worksheet as unknown as Record<string, unknown>
  );
  const lessonId = String(payload.lessonId);
  try {
    await setDoc(doc(db, 'weekly_worksheets', lessonId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `weekly_worksheets/${lessonId}`);
  }
}

export async function publishLessonBundle(lesson: Lesson, actor: { uid: string; name: string }) {
  const cleanIdVal = sanitizeDocId(lesson.id);
  let currentPath = `lessons/${cleanIdVal}`;
  try {
    const lessonRef = doc(db, 'lessons', cleanIdVal);
    // Always inspect all paired asset docs regardless of stale flags on the lesson doc
    const [pptSnap, vidSnap, assignSnap, weeklySnap] = await Promise.all([
      getDoc(doc(db, 'ppt_content', cleanIdVal)),
      getDoc(doc(db, 'video_content', cleanIdVal)),
      getDoc(doc(db, 'assignments', cleanIdVal)),
      getDoc(doc(db, 'weekly_worksheets', cleanIdVal)),
    ]);

    const lessonStatusPatch: Record<string, unknown> = {
      status: 'published',
      updatedBy: sanitizeDocId(actor.uid),
      updatedByName: clampStr(actor.name, 160),
      updatedAt: serverTimestamp(),
      ...(pptSnap.exists() ? { pptStatus: 'ready' } : {}),
      ...(vidSnap.exists() ? { videoStatus: 'ready' } : {}),
      ...(assignSnap.exists() ? { assignmentStatus: 'ready' } : {}),
    };

    const batch = writeBatch(db);
    batch.update(lessonRef, lessonStatusPatch);
    if (pptSnap.exists()) {
      batch.update(doc(db, 'ppt_content', cleanIdVal), {
        status: 'published',
        updatedAt: serverTimestamp(),
      });
    }
    if (vidSnap.exists()) {
      batch.update(doc(db, 'video_content', cleanIdVal), {
        status: 'published',
        updatedAt: serverTimestamp(),
      });
    }
    if (assignSnap.exists()) {
      batch.update(doc(db, 'assignments', cleanIdVal), {
        status: 'published',
        updatedAt: serverTimestamp(),
      });
    }
    if (weeklySnap.exists()) {
      batch.update(doc(db, 'weekly_worksheets', cleanIdVal), {
        status: 'published',
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (batchErr) {
      const errCode = (batchErr as { code?: string } | null)?.code;
      if (errCode !== 'permission-denied' && errCode !== 'not-found') throw batchErr;
      const tokenDiag = errCode === 'permission-denied' ? await refreshAuthTokenClaims() : null;
      console.warn('[publishLessonBundle] Batch failed, running per-document self-heal', {
        lessonId: cleanIdVal,
        errCode,
        tokenDiag,
      });

      currentPath = `lessons/${cleanIdVal}`;
      const lessonSnap = await getDoc(lessonRef);
      if (!lessonSnap.exists()) throw batchErr;
      const existingData = lessonSnap.data() as Record<string, unknown>;
      const cleanMerged = sanitizeLessonPayload({
        ...existingData,
        status: 'published',
        updatedBy: sanitizeDocId(actor.uid),
        updatedByName: clampStr(actor.name, 160),
        ...(pptSnap.exists() ? { pptStatus: 'ready' } : {}),
        ...(vidSnap.exists() ? { videoStatus: 'ready' } : {}),
        ...(assignSnap.exists() ? { assignmentStatus: 'ready' } : {}),
      });
      const hadTimestamp = isFirestoreTimestampLike(existingData.createdAt);
      try {
        await setDoc(lessonRef, {
          ...cleanMerged,
          createdAt: hadTimestamp ? existingData.createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (healErr) {
        const healCode = (healErr as { code?: string } | null)?.code;
        if (healCode !== 'permission-denied' || !hadTimestamp) throw healErr;
        await setDoc(lessonRef, {
          ...cleanMerged,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (pptSnap.exists()) {
        currentPath = `ppt_content/${cleanIdVal}`;
        const cleanedPpt = sanitizePptPayload(cleanIdVal, {
          ...(pptSnap.data() as Record<string, unknown>),
          classId: cleanMerged.classId,
          status: 'published',
        });
        await setDoc(doc(db, 'ppt_content', cleanIdVal), {
          ...cleanedPpt,
          updatedAt: serverTimestamp(),
        });
      }
      if (vidSnap.exists()) {
        currentPath = `video_content/${cleanIdVal}`;
        const cleanedVid = sanitizeVideoPayload(cleanIdVal, {
          ...(vidSnap.data() as Record<string, unknown>),
          classId: cleanMerged.classId,
          status: 'published',
        });
        await setDoc(doc(db, 'video_content', cleanIdVal), {
          ...cleanedVid,
          updatedAt: serverTimestamp(),
        });
      }
      if (assignSnap.exists()) {
        currentPath = `assignments/${cleanIdVal}`;
        const cleanedAssign = sanitizeAssignmentPayload(cleanIdVal, {
          ...(assignSnap.data() as Record<string, unknown>),
          classId: cleanMerged.classId,
          status: 'published',
        });
        await setDoc(doc(db, 'assignments', cleanIdVal), {
          ...cleanedAssign,
          updatedAt: serverTimestamp(),
        });
      }
      if (weeklySnap.exists()) {
        currentPath = `weekly_worksheets/${cleanIdVal}`;
        const cleanedWeekly = sanitizeWeeklyWorksheetPayload(
          cleanIdVal,
          String(cleanMerged.classId || lesson.classId || 'class_4'),
          'published',
          weeklySnap.data() as Record<string, unknown>
        );
        await setDoc(doc(db, 'weekly_worksheets', cleanIdVal), {
          ...cleanedWeekly,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await logAuditEvent({
      actorId: actor.uid,
      actorName: actor.name,
      action: 'lesson_published',
      targetType: 'lesson',
      targetId: cleanIdVal,
      summary: `Published Day ${lesson.dayNumber}: ${lesson.title}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPath);
  }
}

// ------------------------------------------------------------------
// Cross-Device Student Progress
// ------------------------------------------------------------------
export async function fetchStudentProgress(studentId: string): Promise<StudentProgress[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'student_progress'), where('studentId', '==', studentId), limit(300))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentProgress, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'student_progress');
  }
}

export async function fetchAllStudentProgress(): Promise<StudentProgress[]> {
  try {
    const snap = await getDocs(query(collection(db, 'student_progress'), limit(500)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentProgress, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'student_progress');
  }
}

export async function upsertStudentProgress(params: {
  studentId: string;
  lesson: Lesson;
  existing?: StudentProgress | null;
  patch: Partial<Pick<StudentProgress, 'theoryCompleted' | 'pptViewed' | 'assignmentSubmitted' | 'bookmarked' | 'assignmentResponses' | 'score'>>;
}): Promise<void> {
  const id = `${params.studentId}_${params.lesson.id}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'student_progress', id);
  const nextTheory = params.patch.theoryCompleted ?? params.existing?.theoryCompleted ?? false;
  const nextPpt = params.patch.pptViewed ?? params.existing?.pptViewed ?? false;
  const nextAssign = params.patch.assignmentSubmitted ?? params.existing?.assignmentSubmitted ?? false;
  const nextBookmark = params.patch.bookmarked ?? params.existing?.bookmarked ?? false;
  const nextScore = params.patch.score ?? params.existing?.score;
  const hasQuiz = typeof nextScore === 'number' && Number.isFinite(nextScore);
  const nextStatus: StudentProgress['status'] =
    nextAssign && (nextTheory || nextPpt || hasQuiz)
      ? 'completed'
      : nextTheory || nextPpt || nextAssign || hasQuiz
        ? 'in_progress'
        : 'not_started';

  try {
    if (params.existing) {
      await updateDoc(ref, {
        status: nextStatus,
        theoryCompleted: nextTheory,
        pptViewed: nextPpt,
        assignmentSubmitted: nextAssign,
        bookmarked: nextBookmark,
        ...(params.patch.assignmentResponses !== undefined
          ? { assignmentResponses: params.patch.assignmentResponses }
          : {}),
        ...(params.patch.score !== undefined ? { score: params.patch.score } : {}),
        ...(nextStatus === 'completed' ? { completedAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        studentId: params.studentId,
        lessonId: params.lesson.id,
        classId: params.lesson.classId,
        subjectId: params.lesson.subjectId,
        chapterId: params.lesson.chapterId,
        dayNumber: params.lesson.dayNumber,
        status: nextStatus,
        theoryCompleted: nextTheory,
        pptViewed: nextPpt,
        assignmentSubmitted: nextAssign,
        bookmarked: nextBookmark,
        assignmentResponses: params.patch.assignmentResponses ?? {},
        ...(params.patch.score !== undefined ? { score: params.patch.score } : {}),
        ...(nextStatus === 'completed' ? { completedAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `student_progress/${id}`);
  }
}

/**
 * Persists an auto-check result from a staff Performance Report view without emitting a fatal
 * console error if the project's live Firestore rules have not yet been republished with staff write access.
 */
export async function trySaveStudentAutoCheck(params: {
  studentId: string;
  lesson: Lesson;
  existing: StudentProgress;
  assignmentResponses: Record<string, string>;
}): Promise<{ saved: boolean; permissionDenied: boolean }> {
  const id = `${params.studentId}_${params.lesson.id}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'student_progress', id);
  const nextTheory = params.existing.theoryCompleted ?? false;
  const nextPpt = params.existing.pptViewed ?? false;
  const nextAssign = true;
  const nextBookmark = params.existing.bookmarked ?? false;
  const nextScore = params.existing.score;
  const hasQuiz = typeof nextScore === 'number' && Number.isFinite(nextScore);
  const nextStatus: StudentProgress['status'] =
    nextAssign && (nextTheory || nextPpt || hasQuiz) ? 'completed' : 'in_progress';

  try {
    await updateDoc(ref, {
      status: nextStatus,
      theoryCompleted: nextTheory,
      pptViewed: nextPpt,
      assignmentSubmitted: nextAssign,
      bookmarked: nextBookmark,
      assignmentResponses: params.assignmentResponses,
      ...(hasQuiz ? { score: nextScore } : {}),
      ...(nextStatus === 'completed' ? { completedAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
    });
    return { saved: true, permissionDenied: false };
  } catch (error) {
    const errObj = error as { code?: string; message?: string };
    const msg = String(errObj?.message || '').toLowerCase();
    if (errObj?.code === 'permission-denied' || msg.includes('missing or insufficient permissions')) {
      return { saved: false, permissionDenied: true };
    }
    return { saved: false, permissionDenied: false };
  }
}

// ------------------------------------------------------------------
// Audit Logs
// ------------------------------------------------------------------
export async function logAuditEvent(entry: Omit<AuditLog, 'id' | 'createdAt'>) {
  const id = cleanId('log');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      actorId: entry.actorId,
      actorName: entry.actorName.slice(0, 120),
      action: entry.action.slice(0, 120),
      targetType: entry.targetType.slice(0, 60),
      targetId: entry.targetId.slice(0, 128),
      summary: entry.summary.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Audit log skipped:', error);
  }
}

export async function fetchAuditLogs(): Promise<AuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(60))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }
}

// ------------------------------------------------------------------
// Role Requests (Teacher Registration Approval Queue)
// ------------------------------------------------------------------
const LOCAL_ROLE_REQUESTS_KEY = 'skillx_role_requests_cache';

function readLocalRoleRequests(): RoleRequest[] {
  try {
    const raw = localStorage.getItem(LOCAL_ROLE_REQUESTS_KEY);
    return raw ? (JSON.parse(raw) as RoleRequest[]) : [];
  } catch {
    return [];
  }
}

function writeLocalRoleRequests(items: RoleRequest[]) {
  try {
    localStorage.setItem(LOCAL_ROLE_REQUESTS_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export async function submitRoleRequest(params: {
  uid: string;
  name: string;
  email: string;
  requestedRole: 'teacher' | 'student';
  classId?: string;
}): Promise<{ synced: boolean }> {
  const cleanUid = sanitizeDocId(params.uid);
  const record: RoleRequest = {
    uid: cleanUid,
    name: clampStr(params.name || 'Teacher Applicant', 120),
    email: clampStr(params.email, 200),
    requestedRole: params.requestedRole,
    classId: sanitizeDocId(params.classId || 'class_4', 64),
    status: 'pending',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Keep a local record so same-browser admin review works immediately even before rules redeploy
  const existingLocal = readLocalRoleRequests().filter((r) => r.uid !== cleanUid);
  writeLocalRoleRequests([record, ...existingLocal]);

  try {
    await setDoc(doc(db, 'role_requests', cleanUid), {
      uid: cleanUid,
      name: record.name,
      email: record.email,
      requestedRole: record.requestedRole,
      classId: record.classId,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { synced: true };
  } catch {
    return { synced: false };
  }
}

export async function fetchRoleRequests(): Promise<{ requests: RoleRequest[]; synced: boolean }> {
  const local = readLocalRoleRequests();
  try {
    const snap = await getDocs(query(collection(db, 'role_requests'), limit(150)));
    const remote = snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<RoleRequest, 'uid'>) }));
    const merged = new Map<string, RoleRequest>();
    for (const r of remote) merged.set(r.uid, r);
    for (const r of local) {
      if (!merged.has(r.uid)) merged.set(r.uid, r);
    }
    return { requests: Array.from(merged.values()), synced: true };
  } catch {
    return { requests: local, synced: false };
  }
}

export async function resolveRoleRequest(
  uid: string,
  status: 'approved' | 'rejected'
): Promise<{ synced: boolean }> {
  const cleanUid = sanitizeDocId(uid);
  const local = readLocalRoleRequests().map((r) =>
    r.uid === cleanUid ? { ...r, status, updatedAt: new Date().toISOString() } : r
  );
  writeLocalRoleRequests(local);
  try {
    await updateDoc(doc(db, 'role_requests', cleanUid), {
      status,
      updatedAt: serverTimestamp(),
    });
    return { synced: true };
  } catch {
    return { synced: false };
  }
}

// ------------------------------------------------------------------
// Attendance Tracking (Teachers & Admins + Student History)
// ------------------------------------------------------------------
const LOCAL_ATTENDANCE_KEY = 'skillx_attendance_cache';

function readLocalAttendance(): AttendanceRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_ATTENDANCE_KEY);
    return raw ? (JSON.parse(raw) as AttendanceRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalAttendance(items: AttendanceRecord[]) {
  try {
    localStorage.setItem(LOCAL_ATTENDANCE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function mergeAttendanceLists(
  local: AttendanceRecord[],
  remote: AttendanceRecord[]
): AttendanceRecord[] {
  const merged = new Map<string, AttendanceRecord>();
  for (const r of local) merged.set(r.id, r);
  for (const r of remote) merged.set(r.id, r);
  return Array.from(merged.values()).sort((a, b) => b.date.localeCompare(a.date));
}

function docToAttendanceRecord(id: string, data: Record<string, unknown>): AttendanceRecord {
  const rawUpdatedAt = data.updatedAt as { toDate?: () => Date } | string | undefined;
  const updatedAt =
    typeof rawUpdatedAt === 'string'
      ? rawUpdatedAt
      : rawUpdatedAt && typeof rawUpdatedAt.toDate === 'function'
        ? rawUpdatedAt.toDate().toISOString()
        : undefined;
  return {
    ...(data as Omit<AttendanceRecord, 'id' | 'updatedAt'>),
    id,
    ...(updatedAt ? { updatedAt } : {}),
  };
}

export async function fetchAllAttendance(): Promise<{ records: AttendanceRecord[]; synced: boolean }> {
  const local = readLocalAttendance();
  try {
    const snap = await getDocs(query(collection(db, 'attendance'), limit(1000)));
    const remote = snap.docs.map((d) =>
      docToAttendanceRecord(d.id, d.data() as Record<string, unknown>)
    );
    const records = mergeAttendanceLists(local, remote);
    writeLocalAttendance(records);
    return { records, synced: true };
  } catch {
    return {
      records: local.sort((a, b) => b.date.localeCompare(a.date)),
      synced: false,
    };
  }
}

export async function fetchStudentAttendance(
  studentId: string
): Promise<{ records: AttendanceRecord[]; synced: boolean }> {
  const local = readLocalAttendance().filter((r) => r.studentId === studentId);
  try {
    const snap = await getDocs(
      query(collection(db, 'attendance'), where('studentId', '==', studentId), limit(300))
    );
    const remote = snap.docs.map((d) =>
      docToAttendanceRecord(d.id, d.data() as Record<string, unknown>)
    );
    const records = mergeAttendanceLists(local, remote);
    // Keep other students' cached entries intact while updating this student's entries
    const others = readLocalAttendance().filter((r) => r.studentId !== studentId);
    writeLocalAttendance([...others, ...records]);
    return { records, synced: true };
  } catch {
    return {
      records: local.sort((a, b) => b.date.localeCompare(a.date)),
      synced: false,
    };
  }
}

export function subscribeAllAttendance(
  onUpdate: (records: AttendanceRecord[], synced: boolean) => void
): () => void {
  const q = query(collection(db, 'attendance'), limit(1000));
  return onSnapshot(
    q,
    (snap) => {
      const remote = snap.docs.map((d) =>
        docToAttendanceRecord(d.id, d.data() as Record<string, unknown>)
      );
      const local = readLocalAttendance();
      const records = mergeAttendanceLists(local, remote);
      writeLocalAttendance(records);
      onUpdate(records, true);
    },
    (err) => {
      console.warn('Real-time all-attendance listener error:', err);
      const local = readLocalAttendance().sort((a, b) => b.date.localeCompare(a.date));
      onUpdate(local, false);
    }
  );
}

export function subscribeStudentAttendance(
  studentId: string,
  onUpdate: (records: AttendanceRecord[], synced: boolean) => void
): () => void {
  const q = query(
    collection(db, 'attendance'),
    where('studentId', '==', studentId),
    limit(300)
  );
  return onSnapshot(
    q,
    (snap) => {
      const remote = snap.docs.map((d) =>
        docToAttendanceRecord(d.id, d.data() as Record<string, unknown>)
      );
      const allLocal = readLocalAttendance();
      const localMine = allLocal.filter((r) => r.studentId === studentId);
      const records = mergeAttendanceLists(localMine, remote);
      const others = allLocal.filter((r) => r.studentId !== studentId);
      writeLocalAttendance([...others, ...records]);
      onUpdate(records, true);
    },
    (err) => {
      console.warn('Real-time student-attendance listener error:', err);
      const localMine = readLocalAttendance()
        .filter((r) => r.studentId === studentId)
        .sort((a, b) => b.date.localeCompare(a.date));
      onUpdate(localMine, false);
    }
  );
}

export async function saveAttendanceBatch(params: {
  entries: Array<{
    studentId: string;
    studentName: string;
    classId: string;
    subjectId?: string;
    lessonId?: string;
    date: string;
    status: AttendanceStatus;
    note?: string;
  }>;
  actor: { uid: string; name: string };
}): Promise<{ synced: boolean; savedCount: number; error?: string }> {
  const existingLocal = readLocalAttendance();
  const localMap = new Map<string, AttendanceRecord>();
  for (const r of existingLocal) localMap.set(r.id, r);

  const docsToWrite: AttendanceRecord[] = params.entries.map((entry) => {
    const id = sanitizeDocId(`${entry.date}_${entry.classId}_${entry.studentId}`);
    const rec: AttendanceRecord = {
      id,
      studentId: sanitizeDocId(entry.studentId),
      studentName: clampStr(entry.studentName || 'Student', 120),
      classId: sanitizeDocId(entry.classId, 64),
      ...(entry.subjectId ? { subjectId: sanitizeDocId(entry.subjectId, 128) } : {}),
      ...(entry.lessonId ? { lessonId: sanitizeDocId(entry.lessonId, 128) } : {}),
      date: clampStr(entry.date, 16),
      status: entry.status,
      ...(entry.note !== undefined ? { note: clampStr(entry.note, 200) } : {}),
      markedBy: sanitizeDocId(params.actor.uid),
      markedByName: clampStr(params.actor.name || 'Staff', 120),
      updatedAt: new Date().toISOString(),
    };
    localMap.set(id, rec);
    return rec;
  });

  writeLocalAttendance(Array.from(localMap.values()));

  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < docsToWrite.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const rec of docsToWrite.slice(i, i + CHUNK_SIZE)) {
        const ref = doc(db, 'attendance', rec.id);
        const payload: Record<string, unknown> = {
          studentId: rec.studentId,
          studentName: rec.studentName,
          classId: rec.classId,
          date: rec.date,
          status: rec.status,
          markedBy: rec.markedBy,
          markedByName: rec.markedByName,
          updatedAt: serverTimestamp(),
        };
        if (rec.subjectId) payload.subjectId = rec.subjectId;
        if (rec.lessonId) payload.lessonId = rec.lessonId;
        if (rec.note !== undefined) payload.note = rec.note;
        batch.set(ref, payload);
      }
      await batch.commit();
    }
    return { synced: true, savedCount: docsToWrite.length };
  } catch (err) {
    console.warn('Attendance Firestore sync failed:', err);
    return {
      synced: false,
      savedCount: docsToWrite.length,
      error: err instanceof Error ? err.message : 'Could not sync attendance to Firestore.',
    };
  }
}

// ------------------------------------------------------------------
// Student Directory (Register No. na001+, School Name, Username)
// ------------------------------------------------------------------
const LOCAL_STUDENT_DIRECTORY_KEY = 'skillx_student_directory_cache';
const LOCAL_REG_SEQ_KEY = 'skillx_last_register_seq';

export function readLocalStudentDirectory(): StudentDirectoryEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_STUDENT_DIRECTORY_KEY);
    return raw ? (JSON.parse(raw) as StudentDirectoryEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalStudentDirectory(items: StudentDirectoryEntry[]) {
  try {
    localStorage.setItem(LOCAL_STUDENT_DIRECTORY_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export function readLocalRegSeqFloor(): number {
  try {
    const raw = localStorage.getItem(LOCAL_REG_SEQ_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function recordLocalRegSeq(seq: number): void {
  if (!Number.isFinite(seq) || seq <= 0) return;
  try {
    const current = readLocalRegSeqFloor();
    if (seq > current) {
      localStorage.setItem(LOCAL_REG_SEQ_KEY, String(Math.floor(seq)));
    }
  } catch {
    // ignore storage errors
  }
}

export function extractRegisterSequence(regNoOrEmail?: string | null): number {
  if (!regNoOrEmail) return 0;
  const base = regNoOrEmail.trim().toLowerCase().split('@')[0] || '';
  const match = base.match(/^na(\d+)$/);
  return match ? parseInt(match[1], 10) || 0 : 0;
}

export function formatRegisterNumber(seq: number): string {
  const safe = Math.max(1, Math.floor(seq));
  return `na${String(safe).padStart(3, '0')}`;
}

export function extractRegisterNumberFromUser(
  user?: { email?: string | null } | null,
  dir?: StudentDirectoryEntry | null
): string | undefined {
  if (dir?.registerNumber && dir.registerNumber.trim()) {
    return dir.registerNumber.trim().toLowerCase();
  }
  const usernameSeq = extractRegisterSequence(dir?.username);
  if (usernameSeq > 0) return formatRegisterNumber(usernameSeq);
  const emailSeq = extractRegisterSequence(user?.email || dir?.email);
  if (emailSeq > 0) return formatRegisterNumber(emailSeq);
  return undefined;
}

export function collectUsedRegisterNumbers(
  entries: StudentDirectoryEntry[],
  users: Array<{ email?: string | null }> = []
): Set<string> {
  const used = new Set<string>();
  const addIfReg = (value?: string | null) => {
    const seq = extractRegisterSequence(value);
    if (seq > 0) used.add(formatRegisterNumber(seq));
  };
  for (const e of entries) {
    addIfReg(e.registerNumber);
    addIfReg(e.username);
    addIfReg(e.email);
  }
  for (const e of readLocalStudentDirectory()) {
    addIfReg(e.registerNumber);
    addIfReg(e.username);
    addIfReg(e.email);
  }
  for (const u of users) {
    addIfReg(u.email);
  }
  return used;
}

export function getNextRegisterSequence(
  entries: StudentDirectoryEntry[],
  users: Array<{ email?: string | null }> = []
): number {
  let maxSeq = readLocalRegSeqFloor();
  const check = (value?: string | null) => {
    const n = extractRegisterSequence(value);
    if (n > maxSeq) maxSeq = n;
  };
  for (const e of entries) {
    check(e.registerNumber);
    check(e.username);
    check(e.email);
  }
  for (const e of readLocalStudentDirectory()) {
    check(e.registerNumber);
    check(e.username);
    check(e.email);
  }
  for (const u of users) {
    check(u.email);
  }
  return maxSeq + 1;
}

export async function fetchStudentDirectory(): Promise<{
  entries: StudentDirectoryEntry[];
  synced: boolean;
}> {
  const local = readLocalStudentDirectory();
  try {
    const snap = await getDocs(query(collection(db, 'student_directory'), limit(1000)));
    const remote = snap.docs.map((d) => ({
      uid: d.id,
      ...(d.data() as Omit<StudentDirectoryEntry, 'uid'>),
    }));
    const merged = new Map<string, StudentDirectoryEntry>();
    for (const item of local) merged.set(item.uid, item);
    for (const item of remote) merged.set(item.uid, item);
    const list = Array.from(merged.values()).sort(
      (a, b) => extractRegisterSequence(a.registerNumber) - extractRegisterSequence(b.registerNumber)
    );
    writeLocalStudentDirectory(list);
    for (const item of list) {
      recordLocalRegSeq(extractRegisterSequence(item.registerNumber || item.username || item.email));
    }
    return { entries: list, synced: true };
  } catch {
    const list = [...local].sort(
      (a, b) => extractRegisterSequence(a.registerNumber) - extractRegisterSequence(b.registerNumber)
    );
    return { entries: list, synced: false };
  }
}

export async function fetchMyStudentDirectoryEntry(
  uid: string
): Promise<StudentDirectoryEntry | null> {
  const cleanUid = sanitizeDocId(uid);
  if (!cleanUid) return null;
  try {
    const snap = await getDoc(doc(db, 'student_directory', cleanUid));
    if (!snap.exists()) return null;
    return {
      uid: snap.id,
      ...(snap.data() as Omit<StudentDirectoryEntry, 'uid'>),
    };
  } catch (err) {
    console.warn('[fetchMyStudentDirectoryEntry] Could not read student directory entry:', err);
    return null;
  }
}

export async function saveStudentDirectoryEntry(
  entry: Omit<StudentDirectoryEntry, 'createdAt' | 'updatedAt'>
): Promise<{ synced: boolean; entry: StudentDirectoryEntry }> {
  const cleanUid = sanitizeDocId(entry.uid);
  const cleanRegNo = clampStr(entry.registerNumber.trim().toLowerCase(), 32);
  const cleanEntry: StudentDirectoryEntry = {
    uid: cleanUid,
    registerNumber: cleanRegNo,
    name: clampStr(entry.name.trim(), 120),
    schoolName: clampStr(entry.schoolName.trim(), 160),
    classId: sanitizeDocId(entry.classId || 'class_4', 64),
    username: clampStr(entry.username.trim().toLowerCase(), 64),
    email: clampStr(entry.email.trim().toLowerCase(), 200),
    ...(entry.phone?.trim() ? { phone: clampStr(entry.phone.trim(), 32) } : {}),
    ...(entry.createdBy ? { createdBy: sanitizeDocId(entry.createdBy, 128) } : {}),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  recordLocalRegSeq(extractRegisterSequence(cleanRegNo));

  const local = readLocalStudentDirectory().filter((item) => item.uid !== cleanUid);
  writeLocalStudentDirectory(
    [...local, cleanEntry].sort(
      (a, b) => extractRegisterSequence(a.registerNumber) - extractRegisterSequence(b.registerNumber)
    )
  );

  const ref = doc(db, 'student_directory', cleanUid);
  const basePayload: Record<string, unknown> = {
    uid: cleanEntry.uid,
    registerNumber: cleanEntry.registerNumber,
    name: cleanEntry.name,
    schoolName: cleanEntry.schoolName,
    classId: cleanEntry.classId,
    username: cleanEntry.username,
    email: cleanEntry.email,
    updatedAt: serverTimestamp(),
  };
  if (cleanEntry.phone) basePayload.phone = cleanEntry.phone;
  if (cleanEntry.createdBy) basePayload.createdBy = cleanEntry.createdBy;

  const writeToCloud = async () => {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      const preservedCreatedAt = isFirestoreTimestampLike(existingData.createdAt)
        ? existingData.createdAt
        : serverTimestamp();
      const preservedSchool =
        cleanEntry.schoolName || (typeof existingData.schoolName === 'string' ? existingData.schoolName : '');
      const nextPayload: Record<string, unknown> = {
        ...basePayload,
        schoolName: clampStr(preservedSchool, 160),
        createdAt: preservedCreatedAt,
      };
      if (!nextPayload.createdBy && typeof existingData.createdBy === 'string' && existingData.createdBy) {
        nextPayload.createdBy = sanitizeDocId(existingData.createdBy, 128);
      }
      await setDoc(ref, nextPayload);
    } else {
      await setDoc(ref, {
        ...basePayload,
        createdAt: serverTimestamp(),
      });
    }
  };

  try {
    await writeToCloud();
    return { synced: true, entry: cleanEntry };
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'permission-denied') {
      try {
        await refreshAuthTokenClaims();
        await writeToCloud();
        return { synced: true, entry: cleanEntry };
      } catch (retryErr) {
        console.warn('[saveStudentDirectoryEntry] Retry after token refresh failed:', retryErr);
      }
    } else {
      console.warn('[saveStudentDirectoryEntry] Cloud sync failed:', err);
    }
    return { synced: false, entry: cleanEntry };
  }
}

// ------------------------------------------------------------------
// Student Credentials (Staff/Admin only — hidden from students)
// Automatically keeps generated student passwords ready when sharing
// ------------------------------------------------------------------
export const LOCAL_STUDENT_PASSWORDS_KEY = 'skillx_admin_student_passwords';

export function readLocalStudentPasswords(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LOCAL_STUDENT_PASSWORDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeLocalStudentPasswords(map: Record<string, string>): void {
  try {
    localStorage.setItem(LOCAL_STUDENT_PASSWORDS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export async function fetchStudentPasswords(): Promise<{
  passwords: Record<string, string>;
  synced: boolean;
}> {
  const local = readLocalStudentPasswords();
  try {
    const snap = await getDocs(query(collection(db, 'student_credentials'), limit(1000)));
    const merged: Record<string, string> = { ...local };
    snap.docs.forEach((d) => {
      const data = d.data() as { uid?: string; password?: string };
      const uid = sanitizeDocId(data.uid || d.id);
      if (uid && typeof data.password === 'string' && data.password.length >= 6) {
        merged[uid] = data.password;
      }
    });
    writeLocalStudentPasswords(merged);
    return { passwords: merged, synced: true };
  } catch {
    return { passwords: local, synced: false };
  }
}

export async function saveStudentPasswordsBatch(
  patch: Record<string, string>,
  actorUid?: string
): Promise<{ synced: boolean }> {
  const entries = Object.entries(patch)
    .map(([uid, password]) => ({
      uid: sanitizeDocId(uid),
      password: clampStr(password.trim(), 128),
    }))
    .filter((item) => item.uid && item.password.length >= 6);

  if (entries.length === 0) {
    return { synced: true };
  }

  const nextLocal = { ...readLocalStudentPasswords() };
  for (const item of entries) {
    nextLocal[item.uid] = item.password;
  }
  writeLocalStudentPasswords(nextLocal);

  const cleanActor = actorUid ? sanitizeDocId(actorUid, 128) : '';

  const commitBatch = async () => {
    const chunkSize = 400;
    for (let i = 0; i < entries.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const item of entries.slice(i, i + chunkSize)) {
        const ref = doc(db, 'student_credentials', item.uid);
        const payload: Record<string, unknown> = {
          uid: item.uid,
          password: item.password,
          updatedAt: serverTimestamp(),
        };
        if (cleanActor) payload.updatedBy = cleanActor;
        batch.set(ref, payload);
      }
      await batch.commit();
    }
  };

  try {
    await commitBatch();
    return { synced: true };
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'permission-denied') {
      try {
        await refreshAuthTokenClaims();
        await commitBatch();
        return { synced: true };
      } catch {
        return { synced: false };
      }
    }
    return { synced: false };
  }
}

export async function fetchStudentPasswordByUid(
  uid: string
): Promise<{ password: string | null; synced: boolean }> {
  const cleanUid = sanitizeDocId(uid);
  if (!cleanUid) return { password: null, synced: false };
  const localMap = readLocalStudentPasswords();
  const localPass = localMap[cleanUid] || null;
  try {
    const snap = await getDoc(doc(db, 'student_credentials', cleanUid));
    if (snap.exists()) {
      const data = snap.data() as { password?: string };
      if (typeof data.password === 'string' && data.password.length >= 6) {
        const nextLocal = { ...localMap, [cleanUid]: data.password };
        writeLocalStudentPasswords(nextLocal);
        return { password: data.password, synced: true };
      }
    }
    return { password: localPass, synced: true };
  } catch {
    return { password: localPass, synced: false };
  }
}

export interface PendingPasswordResetRecord {
  uid: string;
  registerNumber?: string;
  verificationCode: string;
  newPassword: string;
  recoveryEmail: string;
  verificationUrl: string;
  createdAt: string;
}

const LOCAL_PENDING_RESETS_KEY = 'skillx_pending_password_resets';

export function readPendingPasswordResets(): Record<string, PendingPasswordResetRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_PENDING_RESETS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, PendingPasswordResetRecord>;
  } catch {
    return {};
  }
}

export function savePendingPasswordReset(record: PendingPasswordResetRecord): void {
  const cleanUid = sanitizeDocId(record.uid);
  if (!cleanUid) return;
  try {
    const all = readPendingPasswordResets();
    all[cleanUid] = { ...record, uid: cleanUid };
    localStorage.setItem(LOCAL_PENDING_RESETS_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
}

export function getPendingPasswordReset(uid: string): PendingPasswordResetRecord | null {
  const cleanUid = sanitizeDocId(uid);
  if (!cleanUid) return null;
  return readPendingPasswordResets()[cleanUid] || null;
}

export function clearPendingPasswordReset(uid: string): void {
  const cleanUid = sanitizeDocId(uid);
  if (!cleanUid) return;
  try {
    const all = readPendingPasswordResets();
    if (cleanUid in all) {
      delete all[cleanUid];
      localStorage.setItem(LOCAL_PENDING_RESETS_KEY, JSON.stringify(all));
    }
  } catch {
    // ignore storage errors
  }
}

const LOCAL_PENDING_SYNC_KEY = 'skillx_pending_password_sync';

export function readPendingPasswordSync(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LOCAL_PENDING_SYNC_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

export function queuePasswordForAdminSync(uid: string, password: string): void {
  const cleanUid = sanitizeDocId(uid);
  const cleanPass = clampStr(password.trim(), 128);
  if (!cleanUid || cleanPass.length < 6) return;
  try {
    const all = readPendingPasswordSync();
    all[cleanUid] = cleanPass;
    localStorage.setItem(LOCAL_PENDING_SYNC_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
}

export function clearPendingPasswordSync(uids?: string[]): void {
  try {
    if (!uids || uids.length === 0) {
      localStorage.removeItem(LOCAL_PENDING_SYNC_KEY);
      return;
    }
    const all = readPendingPasswordSync();
    for (const u of uids) delete all[u];
    localStorage.setItem(LOCAL_PENDING_SYNC_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
}

export async function deleteStudentRecord(
  uid: string
): Promise<{ deletedUser: boolean; deletedDirectory: boolean; deletedCredentials: boolean }> {
  const cleanUid = sanitizeDocId(uid);
  if (!cleanUid) {
    return { deletedUser: false, deletedDirectory: false, deletedCredentials: false };
  }

  // Always clear local caches first so UI updates consistently
  try {
    const remainingDir = readLocalStudentDirectory().filter((item) => item.uid !== cleanUid);
    writeLocalStudentDirectory(remainingDir);
  } catch {
    // ignore storage errors
  }
  try {
    const localPasswords = readLocalStudentPasswords();
    if (cleanUid in localPasswords) {
      delete localPasswords[cleanUid];
      writeLocalStudentPasswords(localPasswords);
    }
  } catch {
    // ignore storage errors
  }
  clearPendingPasswordReset(cleanUid);
  clearPendingPasswordSync([cleanUid]);

  let deletedUser = false;
  let deletedDirectory = false;
  let deletedCredentials = false;

  try {
    await deleteDoc(doc(db, 'users', cleanUid));
    deletedUser = true;
  } catch (err) {
    console.warn('[deleteStudentRecord] Could not delete users doc:', err);
  }

  try {
    await deleteDoc(doc(db, 'student_directory', cleanUid));
    deletedDirectory = true;
  } catch (err) {
    console.warn('[deleteStudentRecord] Could not delete student_directory doc:', err);
  }

  try {
    await deleteDoc(doc(db, 'student_credentials', cleanUid));
    deletedCredentials = true;
  } catch (err) {
    console.warn('[deleteStudentRecord] Could not delete student_credentials doc:', err);
  }

  return { deletedUser, deletedDirectory, deletedCredentials };
}

