import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getFirestore,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { adminUpdateUser } from './curriculumService.ts';
import { auth as primaryAuth } from './firebase.ts';

const SECONDARY_APP_NAME = 'skillx_account_provisioner';
export const INSTITUTION_NAME = 'nattonskillxjunior';
export const STUDENT_LOGIN_DOMAIN = 'skillxjunior.in';
export const ADMIN_RECOVERY_EMAIL = 'juniornattonskillx@gmail.com';
export const PLATFORM_LOGIN_URL = 'https://tool-three-beta.vercel.app/';
export const STUDENT_PORTAL_LOGIN_URL = 'https://tool-three-beta.vercel.app/?login=student';

function getSecondaryFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  const existing = getApps().find((a) => a.name === SECONDARY_APP_NAME);
  const secondaryApp = existing || initializeApp(firebaseConfig, SECONDARY_APP_NAME);
  return {
    app: secondaryApp,
    auth: getAuth(secondaryApp),
    db: getFirestore(secondaryApp, firebaseConfig.firestoreDatabaseId),
  };
}

const EASY_WORDS = [
  'Star',
  'Sun',
  'Sky',
  'Moon',
  'Blue',
  'Gold',
  'Code',
  'Spark',
  'Glow',
  'Learn',
  'Brain',
  'Smart',
  'Nova',
  'Wave',
  'Leaf',
  'Peak',
];

/**
 * Generates an easy-to-remember password for students (e.g., Star@428).
 */
export function generateSecurePassword(): string {
  const bytes = new Uint32Array(4);
  crypto.getRandomValues(bytes);
  const word = EASY_WORDS[bytes[0] % EASY_WORDS.length];
  const digits = String(100 + (bytes[1] % 900));
  return `${word}@${digits}`;
}

/**
 * Generates a 6-digit verification code for student password reset confirmation.
 */
export function generateVerificationCode(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(100000 + (bytes[0] % 900000));
}

export function usernameToAuthEmail(usernameOrEmail: string, domain = STUDENT_LOGIN_DOMAIN): string {
  const trimmed = usernameOrEmail.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed;
  const cleanDomain = domain.trim().toLowerCase().replace(/^@+/, '') || STUDENT_LOGIN_DOMAIN;
  const cleanLocal = trimmed.replace(/[^a-z0-9._-]/g, '');
  return `${cleanLocal}@${cleanDomain}`;
}

export function suggestStudentEmail(name: string, className: string, domain: string): string {
  const cleanDomain = (domain || STUDENT_LOGIN_DOMAIN)
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9.-]/g, '') || STUDENT_LOGIN_DOMAIN;

  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join('.');

  const gradeMatch = className.match(/\d+/);
  const gradeTag = gradeMatch ? `.c${gradeMatch[0]}` : '';
  const bytes = new Uint16Array(1);
  crypto.getRandomValues(bytes);
  const suffix = String(100 + (bytes[0] % 900));

  const localPart = `${slug || 'student'}${gradeTag}.${suffix}`;
  return `${localPart}@${cleanDomain}`;
}

export function mapProvisionAuthError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Username / email is already registered.';
    case 'auth/invalid-email':
      return 'Invalid username or email format.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Current password is incorrect.';
    case 'auth/operation-not-allowed':
      return 'Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method.';
    case 'auth/too-many-requests':
      return 'Too many requests — wait a minute and retry.';
    case 'auth/network-request-failed':
      return 'Network error. Check internet connection and retry.';
    default:
      return err instanceof Error ? err.message : 'Could not complete account request.';
  }
}

export interface ProvisionAccountInput {
  name: string;
  email: string;
  password: string;
  classId: string;
  role: 'student' | 'teacher';
  sendVerification?: boolean;
}

export interface ProvisionAccountResult {
  success: boolean;
  uid?: string;
  name: string;
  email: string;
  password: string;
  classId: string;
  role: 'student' | 'teacher';
  registerNumber?: string;
  schoolName?: string;
  username?: string;
  phone?: string;
  rolePromoted?: boolean;
  verificationSent?: boolean;
  error?: string;
}

/**
 * Creates a real Firebase Auth account + Firestore profile via a secondary Firebase App
 * so the currently signed-in Admin/Teacher is never logged out.
 */
export async function createAccountByAdmin(
  input: ProvisionAccountInput
): Promise<ProvisionAccountResult> {
  const name = input.name.trim().slice(0, 120);
  const email = usernameToAuthEmail(input.email).slice(0, 200);
  const password = input.password;
  const classId = (input.classId || 'class_4').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'class_4';
  const role: 'student' | 'teacher' = input.role === 'teacher' ? 'teacher' : 'student';

  if (!name) {
    return { success: false, name, email, password, classId, role, error: 'Student name is required.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, name, email, password, classId, role, error: 'Enter a valid username or email.' };
  }
  if (password.length < 6) {
    return { success: false, name, email, password, classId, role, error: 'Password must be at least 6 characters.' };
  }

  const { auth: secondaryAuth, db: secondaryDb } = getSecondaryFirebase();
  let createdUid = '';
  let verificationSent = false;
  let rolePromoted = role === 'student';

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    createdUid = cred.user.uid;

    await updateProfile(cred.user, { displayName: name }).catch(() => undefined);

    // Strictly uses original 8 allowed keys so account creation always succeeds on existing rules
    await setDoc(doc(secondaryDb, 'users', createdUid), {
      uid: createdUid,
      name,
      email,
      role: 'student',
      classId,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (input.sendVerification || role === 'teacher') {
      await sendEmailVerification(cred.user)
        .then(() => {
          verificationSent = true;
        })
        .catch(() => undefined);
    }

    await signOut(secondaryAuth).catch(() => undefined);

    if (role === 'teacher') {
      try {
        await adminUpdateUser(createdUid, { role: 'teacher' });
        rolePromoted = true;
      } catch {
        rolePromoted = false;
      }
    }

    return {
      success: true,
      uid: createdUid,
      name,
      email,
      password,
      classId,
      role,
      rolePromoted,
      verificationSent,
    };
  } catch (err) {
    await signOut(secondaryAuth).catch(() => undefined);
    return {
      success: false,
      uid: createdUid || undefined,
      name,
      email,
      password,
      classId,
      role,
      error: mapProvisionAuthError(err),
    };
  }
}

/**
 * Verifies a student's actual Firebase Auth password via the secondary app
 * so the Admin is never logged out and no dummy/unverified password is saved.
 */
export async function verifyUserCredentialsByAdmin(params: {
  email: string;
  password: string;
}): Promise<void> {
  const email = usernameToAuthEmail(params.email);
  if (!email) throw new Error('Student username/email is missing.');
  if (!params.password) throw new Error('Enter the student’s password to verify.');

  const { auth: secondaryAuth } = getSecondaryFirebase();
  try {
    await signInWithEmailAndPassword(secondaryAuth, email, params.password);
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('That password does not match this student’s actual login password.');
    }
    throw new Error(mapProvisionAuthError(err));
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
  }
}

/**
 * Changes a student's real Firebase Auth password from the Admin Panel using the secondary app
 * so the currently signed-in Admin is never logged out.
 */
export async function changeUserPasswordByAdmin(params: {
  email: string;
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  const email = usernameToAuthEmail(params.email);
  if (!email) throw new Error('Student username/email is missing.');
  if (!params.currentPassword) throw new Error('Enter the student’s current password.');
  if (params.newPassword.length < 6) throw new Error('New password must be at least 6 characters.');

  const { auth: secondaryAuth } = getSecondaryFirebase();
  try {
    const cred = await signInWithEmailAndPassword(secondaryAuth, email, params.currentPassword);
    if (params.currentPassword !== params.newPassword) {
      await updatePassword(cred.user, params.newPassword);
    }
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('Current password does not match this student’s actual login password.');
    }
    throw new Error(mapProvisionAuthError(err));
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
  }
}

export async function sendPasswordResetToUser(email: string): Promise<void> {
  await sendPasswordResetEmail(primaryAuth, usernameToAuthEmail(email));
}

export function getAppLoginUrl(): string {
  return PLATFORM_LOGIN_URL;
}

export function getStudentLoginUrl(): string {
  return STUDENT_PORTAL_LOGIN_URL;
}

export function buildPasswordResetVerificationUrl(params: {
  uid: string;
  code: string;
  registerNumber?: string;
}): string {
  const isPrivatePreview =
    typeof window !== 'undefined' &&
    /(^|\.)(ais-dev|ais-pre)-.*\.run\.app$/i.test(window.location.hostname);
  const baseOrigin =
    typeof window !== 'undefined' && window.location.origin && !isPrivatePreview
      ? window.location.origin
      : PLATFORM_LOGIN_URL;
  const url = new URL(baseOrigin);
  url.searchParams.set('mode', 'reset-password');
  url.searchParams.set('reset_uid', params.uid);
  url.searchParams.set('verify', params.code);
  if (params.registerNumber) {
    url.searchParams.set('reg', params.registerNumber);
  }
  return url.toString();
}

export function buildPasswordResetEmailMessage(params: {
  name: string;
  registerNumber?: string;
  username?: string;
  email: string;
  className: string;
  verificationCode: string;
  newPassword: string;
  verificationUrl: string;
  loginUrl?: string;
}): string {
  const portalUrl = params.loginUrl || getStudentLoginUrl();
  const lines = [
    `Hello ${INSTITUTION_NAME} Admin (${ADMIN_RECOVERY_EMAIL}),`,
    '',
    `Password Reset & Verification Request for ${params.name}:`,
    `Institution: ${INSTITUTION_NAME}`,
  ];
  if (params.registerNumber) lines.push(`Register No: ${params.registerNumber}`);
  lines.push(`Class: ${params.className}`);
  lines.push(`Username: ${params.username || params.registerNumber || params.email}`);
  lines.push(`Login Email: ${params.email}`);
  lines.push('');
  lines.push(`Verification Code: ${params.verificationCode}`);
  lines.push(`New Password (pending until confirmed): ${params.newPassword}`);
  lines.push(`Verification Link: ${params.verificationUrl}`);
  lines.push(`Student Portal Link: ${portalUrl}`);
  lines.push('');
  lines.push('Click the Verification Link above to verify your Admin email and return to the app to apply this new password. Once updated, the new password becomes active for login and automatically appears when sharing to parents.');
  return lines.join('\n');
}

export function buildRecoveryMailtoHref(subject: string, body: string): string {
  return `mailto:${encodeURIComponent(ADMIN_RECOVERY_EMAIL)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildGmailComposeHref(to: string, subject: string, body: string): string {
  const url = new URL('https://mail.google.com/mail/');
  url.searchParams.set('view', 'cm');
  url.searchParams.set('fs', '1');
  url.searchParams.set('to', to);
  url.searchParams.set('su', subject);
  url.searchParams.set('body', body);
  return url.toString();
}

export function buildRecoveryGmailHref(subject: string, body: string): string {
  return buildGmailComposeHref(ADMIN_RECOVERY_EMAIL, subject, body);
}

export const FIREBASE_AUTH_USERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/users`;

export function normalizeWhatsAppPhone(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function buildWhatsAppHref(message: string, phone?: string): string {
  const digits = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildCredentialsShareMessage(params: {
  name: string;
  email: string;
  username?: string;
  registerNumber?: string;
  schoolName?: string;
  password?: string;
  className: string;
  role: string;
  loginUrl?: string;
}): string {
  const isStudent = params.role !== 'teacher' && params.role !== 'admin' && params.role !== 'super_admin';
  const url = params.loginUrl || (isStudent ? getStudentLoginUrl() : getAppLoginUrl());
  const lines = [
    `Hello ${params.name},`,
    '',
    isStudent
      ? `Your ${INSTITUTION_NAME} Student Portal is ready!`
      : `Your ${INSTITUTION_NAME} (Teacher) account is ready!`,
    `Institution: ${INSTITUTION_NAME}`,
  ];
  if (params.registerNumber) lines.push(`Register No: ${params.registerNumber}`);
  if (params.schoolName) lines.push(`School: ${params.schoolName}`);
  const isSeniorStd = /(?:7|8|9|10)/.test(params.className || '');
  const stdGroupLabel = isStudent
    ? isSeniorStd
      ? 'Std 7–10 Assignments'
      : 'Std 4–6 Assignments'
    : '';
  lines.push(`Class / Std: ${params.className}${stdGroupLabel ? ` (${stdGroupLabel})` : ''}`);
  lines.push(`${isStudent ? 'Student Portal Link' : 'Login Link'}: ${url}`);
  lines.push(`Username: ${params.username || params.registerNumber || params.email}`);
  if (params.password) {
    lines.push(`Password: ${params.password}`);
  } else {
    lines.push('Password: Ask your Admin/Teacher if you need a password update.');
  }
  lines.push('');
  if (isStudent) {
    lines.push('Open the link above on any phone, tablet, or computer and sign in with your Username and Password to access your Course Overview and Assignments.');
  } else {
    lines.push('Click "Start Learning" → Admin / Staff Login and enter your email and password.');
    lines.push('Note: Verify your email inbox once to activate Teacher Panel access.');
  }
  return lines.join('\n');
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
