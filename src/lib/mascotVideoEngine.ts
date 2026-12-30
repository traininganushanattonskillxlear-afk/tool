import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { Lesson, MascotPose, MascotSpeaker, VideoScene } from '../types/curriculum.ts';

export const CLASSROOM_BG_SRC = '/assets/aistudio/Colorful_Sunlit_Classroom_Scene_e6f5400a.png';

export type ActiveMascot = 'Chiku' | 'Anaya';

export const MASCOT_SOLO_SRC: Record<ActiveMascot, string> = {
  Chiku: '/assets/aistudio/Chiku_2.0__Sleek_Friendly_Robot_dc2910a5.png',
  Anaya: '/assets/aistudio/Joyful_Indian_Schoolgirl_Waving_939010d0.png',
};

export const TEACHER_STUDENT_META: Record<
  ActiveMascot,
  {
    label: string;
    role: string;
    voiceLabel: string;
    accent: string;
    softBg: string;
    border: string;
    glow: string;
    pitch: number;
    rateOffset: number;
  }
> = {
  Chiku: {
    label: 'Chiku',
    role: 'Robot Teacher',
    voiceLabel: 'Teacher · Male Voice',
    accent: '#0284C7',
    softBg: '#F0F9FF',
    border: '#7DD3FC',
    glow: 'rgba(56, 189, 248, 0.5)',
    pitch: 0.80,
    rateOffset: -0.02,
  },
  Anaya: {
    label: 'Anaya',
    role: 'Student',
    voiceLabel: 'Student · Female Voice',
    accent: '#7C3AED',
    softBg: '#F5F3FF',
    border: '#C4B5FD',
    glow: 'rgba(167, 139, 250, 0.5)',
    pitch: 1.24,
    rateOffset: 0.05,
  },
};

export type BeatKind =
  | 'intro'
  | 'student_reply'
  | 'explain'
  | 'fill_blank'
  | 'bonus_quiz'
  | 'recap';

export interface FillBlankData {
  sentence: string;
  answer: string;
  studentLine: string;
}

export interface BonusQuizData {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  studentLine: string;
}

export interface AnimatedBeat {
  index: number;
  kind: BeatKind;
  startSec: number;
  endSec: number;
  durationSec: number;
  revealOffsetSec: number;
  speaker: ActiveMascot;
  revealSpeaker?: ActiveMascot;
  pose: MascotPose;
  stage: string;
  onScreenText: string;
  line: string;
  fillBlank?: FillBlankData;
  bonusQuiz?: BonusQuizData;
}

export interface LoadedVideoAssets {
  bg: HTMLImageElement;
  cutouts: Record<ActiveMascot, HTMLCanvasElement>;
}

function normalizeCmp(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function ensureCompleteSentence(text: string): string {
  const c = cleanText(text);
  if (!c) return '';
  return /[.!?]$/.test(c) ? c : `${c}.`;
}

function estimateBeatDurationSec(text: string, hasReveal: boolean): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  const speakSec = Math.max(4.5, Math.ceil(words / 2.3) + 1.5);
  return hasReveal ? Math.max(7, speakSec + 3.5) : speakSec;
}

function cleanSpeakerPrefix(text: string): { speaker?: ActiveMascot; line: string } {
  const trimmed = text.trim();
  const m = trimmed.match(/^(Chiku|Anaya|Teacher|Student|Ajji)\s*[:\-–]\s*(.+)$/i);
  if (m) {
    const raw = m[1].toLowerCase();
    const speaker: ActiveMascot | undefined =
      raw === 'chiku' || raw === 'teacher'
        ? 'Chiku'
        : raw === 'anaya' || raw === 'student'
          ? 'Anaya'
          : undefined;
    return { speaker, line: m[2].trim() };
  }
  return { line: trimmed };
}

function toMascot(speaker: MascotSpeaker | undefined, fallback: ActiveMascot): ActiveMascot {
  if (speaker === 'Chiku') return 'Chiku';
  if (speaker === 'Anaya') return 'Anaya';
  return fallback;
}

function extractSubtopics(lesson: Lesson): string[] {
  const fromField = (lesson.subtopic || '')
    .split(/[,;\n|•]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
  if (fromField.length > 0) return fromField.slice(0, 4);

  const fromHour1 = lesson.practicalActivity?.sessionPlan?.hour1?.subtopics || [];
  if (fromHour1.length > 0) return fromHour1.map((s) => s.trim()).filter(Boolean).slice(0, 4);

  const fromFeatures = (lesson.keyFeatures || []).map((f) => f.title).filter(Boolean);
  if (fromFeatures.length > 0) return fromFeatures.slice(0, 3);

  return [];
}

function pickTopicFillBlank(lesson: Lesson): FillBlankData {
  const topic = cleanText(lesson.topicName || lesson.title || 'Artificial Intelligence');
  const keyTerm = lesson.keyTerms?.[0];
  if (keyTerm?.term && keyTerm.definition) {
    const cleanTerm = cleanText(keyTerm.term);
    const replaced = cleanText(keyTerm.definition.replace(new RegExp(cleanTerm, 'ig'), '______'));
    const sentence = ensureCompleteSentence(
      replaced.includes('______')
        ? replaced
        : `______ is the key idea where ${cleanText(keyTerm.definition)}`
    );
    return {
      sentence,
      answer: cleanTerm,
      studentLine: `The answer is ${cleanTerm}!`,
    };
  }
  if (lesson.examples?.[0]?.title) {
    const ex = cleanText(lesson.examples[0].title);
    return {
      sentence: ensureCompleteSentence(`${ex} is a real-world example of ______`),
      answer: topic,
      studentLine: `The answer is ${topic}!`,
    };
  }
  return {
    sentence: `In today's lesson, ______ helps smart tools solve real-world problems.`,
    answer: topic,
    studentLine: `The missing answer is ${topic}!`,
  };
}

function pickDifferentBonusQuiz(lesson: Lesson): BonusQuizData {
  const mainQuestions = new Set(
    (lesson.quizQuestions || []).map((q) => normalizeCmp(q.question || ''))
  );
  const topic = cleanText(lesson.topicName || lesson.title || 'this concept');
  const example = lesson.examples?.[0]?.title ? cleanText(lesson.examples[0].title) : '';
  const app = lesson.applications?.[0] ? cleanText(lesson.applications[0]) : '';
  const keyTerm = lesson.keyTerms?.[0]?.term ? cleanText(lesson.keyTerms[0].term) : '';

  const candidates: BonusQuizData[] = [
    ...(example
      ? [
          {
            question: `Which everyday example best connects with "${topic}"?`,
            options: [
              example,
              'Turning off the classroom fan',
              'Sharpening a wooden pencil',
              'Closing a blank notebook',
            ] as [string, string, string, string],
            correctIndex: 0,
            studentLine: `Option A is correct: ${example}!`,
          },
        ]
      : []),
    ...(app
      ? [
          {
            question: `Where can we see "${topic}" helping people in real life?`,
            options: ['Inside an empty box', app, 'On a wooden ruler', 'Only in old maps'] as [
              string,
              string,
              string,
              string,
            ],
            correctIndex: 1,
            studentLine: `Option B is correct: ${app}!`,
          },
        ]
      : []),
    ...(keyTerm
      ? [
          {
            question: `Which term belongs directly to today's topic "${topic}"?`,
            options: ['Boiling water', 'Painting a wall', keyTerm, 'Folding paper'] as [
              string,
              string,
              string,
              string,
            ],
            correctIndex: 2,
            studentLine: `Option C is correct: ${keyTerm}!`,
          },
        ]
      : []),
    {
      question: `What is the smartest first step when working with "${topic}"?`,
      options: [
        'Guess without checking',
        'Skip testing the result',
        'Ignore instructions completely',
        'Understand the goal and test carefully',
      ],
      correctIndex: 3,
      studentLine: `Option D is correct: Understand the goal and test carefully!`,
    },
    {
      question: `Why do we learn "${topic}" step by step in class?`,
      options: [
        'To build helpful and reliable solutions',
        'To make devices run slower',
        'To avoid solving problems',
        'To skip learning new ideas',
      ],
      correctIndex: 0,
      studentLine: `Option A is correct: To build helpful and reliable solutions!`,
    },
  ];

  const unique = candidates.find((c) => !mainQuestions.has(normalizeCmp(c.question)));
  return unique || candidates[candidates.length - 1];
}

function parseFillBlankFromScene(scene: VideoScene, lesson: Lesson): FillBlankData {
  const fallback = pickTopicFillBlank(lesson);
  const onScreen = scene.onScreenText || '';
  const visual = scene.visualDescription || '';
  const blankMatch = onScreen.match(/BLANK\s*:\s*([^|]+)/i) || visual.match(/ANSWER\s*:\s*([^|]+)/i);
  const answer = blankMatch ? cleanText(blankMatch[1]) : fallback.answer;
  const parsed = cleanSpeakerPrefix(scene.narration || '');
  const sentence = parsed.line.includes('___') ? ensureCompleteSentence(parsed.line) : fallback.sentence;
  return {
    sentence,
    answer,
    studentLine: `The answer is ${answer}!`,
  };
}

function parseBonusQuizFromScene(scene: VideoScene, lesson: Lesson): BonusQuizData {
  const fallback = pickDifferentBonusQuiz(lesson);
  const visual = scene.visualDescription || '';
  const parsed = cleanSpeakerPrefix(scene.narration || '');
  const optMatch = visual.match(
    /OPTIONS\s*:\s*A\)\s*([^|]+)\|\s*B\)\s*([^|]+)\|\s*C\)\s*([^|]+)\|\s*D\)\s*([^|]+)/i
  );
  const ansMatch = visual.match(/ANSWER\s*:\s*([ABCD])/i);

  if (optMatch && parsed.line) {
    const mainSet = new Set((lesson.quizQuestions || []).map((q) => normalizeCmp(q.question || '')));
    if (!mainSet.has(normalizeCmp(parsed.line))) {
      const letter = (ansMatch?.[1] || 'A').toUpperCase();
      const idx = Math.max(0, Math.min(3, ['A', 'B', 'C', 'D'].indexOf(letter)));
      return {
        question: ensureCompleteSentence(parsed.line),
        options: [
          cleanText(optMatch[1]),
          cleanText(optMatch[2]),
          cleanText(optMatch[3]),
          cleanText(optMatch[4]),
        ],
        correctIndex: idx,
        studentLine: `Option ${letter} is correct: ${cleanText(optMatch[idx + 1])}!`,
      };
    }
  }
  return fallback;
}

export function getStoryboardDurationSec(beats: AnimatedBeat[]): number {
  return beats.length > 0 ? beats[beats.length - 1].endSec : 30;
}

export function buildAnimatedStoryboard(lesson: Lesson, scenes?: VideoScene[]): AnimatedBeat[] {
  const topicTitle = cleanText(lesson.topicName || lesson.title || "Today's Lesson");
  const subtopics = extractSubtopics(lesson);
  const rawList = scenes || [];

  const draft: Array<Omit<AnimatedBeat, 'index' | 'startSec' | 'endSec'>> = [];

  if (rawList.length >= 4) {
    // Use EVERY AI-generated topic & sub-topic scene intact (NO fixed 30s cap!)
    let sawFillBlank = false;
    let sawBonusQuiz = false;

    rawList.forEach((scene, i) => {
      const parsed = cleanSpeakerPrefix(scene.narration || scene.onScreenText || '');
      const isBlank =
        /fill|blank/i.test(scene.stage || '') || (scene.narration || '').includes('___');
      const isQuiz =
        /bonus|video\s*quiz|mcq/i.test(scene.stage || '') ||
        /OPTIONS\s*:/i.test(scene.visualDescription || '');

      if (isBlank && !sawFillBlank) {
        sawFillBlank = true;
        const fb = parseFillBlankFromScene(scene, lesson);
        const promptLine = `Fill in the blank: ${fb.sentence.replace(/_{3,}/g, 'blank')}`;
        const dur = Math.max(scene.durationSec || 0, estimateBeatDurationSec(promptLine, true));
        draft.push({
          kind: 'fill_blank',
          durationSec: dur,
          revealOffsetSec: dur * 0.54,
          speaker: 'Chiku',
          revealSpeaker: 'Anaya',
          pose: 'show',
          stage: scene.stage || 'Fill in the Blanks',
          onScreenText: fb.sentence,
          line: promptLine,
          fillBlank: fb,
        });
        return;
      }

      if (isQuiz && !sawBonusQuiz) {
        sawBonusQuiz = true;
        const bq = parseBonusQuizFromScene(scene, lesson);
        const dur = Math.max(scene.durationSec || 0, estimateBeatDurationSec(bq.question, true));
        draft.push({
          kind: 'bonus_quiz',
          durationSec: dur,
          revealOffsetSec: dur * 0.54,
          speaker: 'Chiku',
          revealSpeaker: 'Anaya',
          pose: 'show',
          stage: scene.stage || 'Bonus Video Quiz',
          onScreenText: bq.question,
          line: bq.question,
          bonusQuiz: bq,
        });
        return;
      }

      const fullLine = ensureCompleteSentence(parsed.line || scene.onScreenText || topicTitle);
      const isFirst = i === 0;
      const isLast = i === rawList.length - 1;
      const speaker: ActiveMascot = isFirst
        ? 'Chiku'
        : isLast
          ? 'Chiku'
          : toMascot(parsed.speaker || scene.speaker, i % 2 === 1 ? 'Anaya' : 'Chiku');
      const kind: BeatKind = isFirst
        ? 'intro'
        : isLast
          ? 'recap'
          : speaker === 'Anaya'
            ? 'student_reply'
            : 'explain';
      const dur = Math.max(scene.durationSec || 0, estimateBeatDurationSec(fullLine, false));
      draft.push({
        kind,
        durationSec: dur,
        revealOffsetSec: dur,
        speaker,
        pose: scene.pose || (isFirst ? 'wave' : isLast ? 'celebrate' : 'demo'),
        stage: scene.stage || (speaker === 'Anaya' ? 'Student Response' : topicTitle),
        // Same complete sentence appears on the chalkboard AND in the subtitle bar!
        onScreenText: fullLine,
        line: fullLine,
      });
    });

    if (!sawFillBlank) {
      const fb = pickTopicFillBlank(lesson);
      const promptLine = `Fill in the blank: ${fb.sentence.replace(/_{3,}/g, 'blank')}`;
      const dur = estimateBeatDurationSec(promptLine, true);
      draft.splice(Math.max(1, draft.length - 1), 0, {
        kind: 'fill_blank',
        durationSec: dur,
        revealOffsetSec: dur * 0.54,
        speaker: 'Chiku',
        revealSpeaker: 'Anaya',
        pose: 'show',
        stage: 'Fill in the Blanks',
        onScreenText: fb.sentence,
        line: promptLine,
        fillBlank: fb,
      });
    }
    if (!sawBonusQuiz) {
      const bq = pickDifferentBonusQuiz(lesson);
      const dur = estimateBeatDurationSec(bq.question, true);
      draft.splice(Math.max(1, draft.length - 1), 0, {
        kind: 'bonus_quiz',
        durationSec: dur,
        revealOffsetSec: dur * 0.54,
        speaker: 'Chiku',
        revealSpeaker: 'Anaya',
        pose: 'show',
        stage: 'Bonus Video Quiz',
        onScreenText: bq.question,
        line: bq.question,
        bonusQuiz: bq,
      });
    }
  } else {
    // Dynamic fallback storyboard built directly from the lesson's exact Topic & Sub-topics
    const introLine = ensureCompleteSentence(
      lesson.hook ||
        `Hello Anaya! Today in Day ${lesson.dayNumber}, we will learn ${topicTitle} step by step`
    );
    draft.push({
      kind: 'intro',
      durationSec: estimateBeatDurationSec(introLine, false),
      revealOffsetSec: 99,
      speaker: 'Chiku',
      pose: 'wave',
      stage: `Day ${lesson.dayNumber} · Topic Intro`,
      onScreenText: introLine,
      line: introLine,
    });

    const replyLine = `Yes Teacher! I am ready to understand ${topicTitle} and all its sub-topics clearly.`;
    draft.push({
      kind: 'student_reply',
      durationSec: estimateBeatDurationSec(replyLine, false),
      revealOffsetSec: 99,
      speaker: 'Anaya',
      pose: 'point',
      stage: 'Student Response',
      onScreenText: replyLine,
      line: replyLine,
    });

    // Dedicated scene for main concept + every sub-topic
    const mainExplain = ensureCompleteSentence(
      lesson.simplerExplanation ||
        lesson.definition ||
        lesson.learningObjective ||
        `${topicTitle} helps us solve real-life problems in a smart and organized way`
    );
    draft.push({
      kind: 'explain',
      durationSec: estimateBeatDurationSec(mainExplain, false),
      revealOffsetSec: 99,
      speaker: 'Chiku',
      pose: 'demo',
      stage: `Topic: ${topicTitle}`,
      onScreenText: mainExplain,
      line: mainExplain,
    });

    subtopics.forEach((st, idx) => {
      const matchFeature = lesson.keyFeatures?.[idx];
      const line = ensureCompleteSentence(
        matchFeature?.description ||
          lesson.recap?.[idx] ||
          `Sub-topic ${idx + 1} is ${st}, which builds our understanding of ${topicTitle}`
      );
      draft.push({
        kind: 'explain',
        durationSec: estimateBeatDurationSec(line, false),
        revealOffsetSec: 99,
        speaker: 'Chiku',
        pose: 'show',
        stage: `Sub-topic ${idx + 1}: ${st}`,
        onScreenText: line,
        line,
      });
    });

    const fb = pickTopicFillBlank(lesson);
    const fbPrompt = `Fill in the blank: ${fb.sentence.replace(/_{3,}/g, 'blank')}`;
    const fbDur = estimateBeatDurationSec(fbPrompt, true);
    draft.push({
      kind: 'fill_blank',
      durationSec: fbDur,
      revealOffsetSec: fbDur * 0.54,
      speaker: 'Chiku',
      revealSpeaker: 'Anaya',
      pose: 'show',
      stage: 'Fill in the Blanks',
      onScreenText: fb.sentence,
      line: fbPrompt,
      fillBlank: fb,
    });

    const bq = pickDifferentBonusQuiz(lesson);
    const bqDur = estimateBeatDurationSec(bq.question, true);
    draft.push({
      kind: 'bonus_quiz',
      durationSec: bqDur,
      revealOffsetSec: bqDur * 0.54,
      speaker: 'Chiku',
      revealSpeaker: 'Anaya',
      pose: 'show',
      stage: 'Bonus Video Quiz',
      onScreenText: bq.question,
      line: bq.question,
      bonusQuiz: bq,
    });

    const recapLine = ensureCompleteSentence(
      `Wonderful work, Anaya! Now revise ${topicTitle} and complete your assignment and both Basic and Advanced quizzes`
    );
    draft.push({
      kind: 'recap',
      durationSec: estimateBeatDurationSec(recapLine, false),
      revealOffsetSec: 99,
      speaker: 'Chiku',
      pose: 'celebrate',
      stage: 'Recap & Next Step',
      onScreenText: recapLine,
      line: recapLine,
    });
  }

  let cursor = 0;
  return draft.map((item, idx) => {
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + item.durationSec).toFixed(2));
    cursor = endSec;
    return {
      ...item,
      index: idx,
      startSec,
      endSec,
      revealOffsetSec: Math.min(item.durationSec, item.revealOffsetSec),
    };
  });
}

export function formatVideoTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function pickMaleTeacherVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const score = (v: SpeechSynthesisVoice): number => {
    const lang = (v.lang || '').toLowerCase();
    const name = (v.name || '').toLowerCase();
    const isFemale = /neerja|heera|veena|ananya|kavya|lekha|kalpana|swara|zira|samantha|victoria|karen|moira|tessa|aria|jenny|ava|emma|sonia|natasha|female/.test(
      name
    );
    const isMale = /ravi|rishi|prabhat|madhur|hemant|daniel|david|mark|alex|fred|george|thomas|guy|brian|andrew|ryan|aaron|oliver|arthur|male/.test(
      name
    );
    if (lang === 'en-in' && isMale) return 130;
    if (lang.startsWith('en-in') && isMale) return 120;
    if (/india|indian/.test(name) && isMale) return 110;
    if (lang.startsWith('hi-in') && isMale) return 100;
    if (lang === 'en-in' && !isFemale) return 90;
    if (lang.startsWith('en') && isMale) return 85;
    if (lang.startsWith('en') && !isFemale) return 55;
    if (lang.startsWith('en')) return 20;
    return 0;
  };
  const sorted = [...voices].sort((a, b) => score(b) - score(a));
  return sorted[0] || voices[0];
}

export function pickFemaleStudentVoice(
  voices: SpeechSynthesisVoice[],
  avoidUri?: string
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const score = (v: SpeechSynthesisVoice): number => {
    const lang = (v.lang || '').toLowerCase();
    const name = (v.name || '').toLowerCase();
    const isFemale = /neerja|heera|veena|ananya|kavya|lekha|kalpana|swara|zira|samantha|victoria|karen|moira|tessa|aria|jenny|ava|emma|sonia|natasha|female/.test(
      name
    );
    const isMale = /ravi|rishi|prabhat|madhur|hemant|daniel|david|mark|alex|fred|george|thomas|guy|brian|andrew|ryan|male/.test(
      name
    );
    let s = 0;
    if (lang === 'en-in' && isFemale) s = 130;
    else if (lang.startsWith('en-in') && isFemale) s = 120;
    else if (/india|indian/.test(name) && isFemale) s = 110;
    else if (lang.startsWith('hi-in') && isFemale) s = 100;
    else if (lang === 'en-in' && !isMale) s = 88;
    else if (lang.startsWith('en') && isFemale) s = 85;
    else if (lang.startsWith('en') && !isMale) s = 55;
    else if (lang.startsWith('en')) s = 20;
    if (avoidUri && v.voiceURI === avoidUri) s -= 30;
    return s;
  };
  const sorted = [...voices].sort((a, b) => score(b) - score(a));
  return sorted[0] || voices[0];
}

export function playSoftTeacherChirp() {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.055);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
    setTimeout(() => void ctx.close(), 200);
  } catch {
    // ignore autoplay restriction
  }
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function makeTransparentCutout(img: HTMLImageElement, maxWidth = 520): HTMLCanvasElement {
  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const visited = new Uint8Array(w * h);

  const isBg = (idx: number) => {
    const o = idx * 4;
    return data[o] >= 232 && data[o + 1] >= 232 && data[o + 2] >= 232;
  };

  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + (w - 1));

  while (stack.length) {
    const idx = stack.pop()!;
    if (visited[idx]) continue;
    visited[idx] = 1;
    if (!isBg(idx)) continue;
    data[idx * 4 + 3] = 0;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && !visited[idx - 1]) stack.push(idx - 1);
    if (x < w - 1 && !visited[idx + 1]) stack.push(idx + 1);
    if (y > 0 && !visited[idx - w]) stack.push(idx - w);
    if (y < h - 1 && !visited[idx + w]) stack.push(idx + w);
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

let cachedAssetsPromise: Promise<LoadedVideoAssets> | null = null;

export function loadMascotVideoAssets(): Promise<LoadedVideoAssets> {
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = Promise.all([
      loadImg(CLASSROOM_BG_SRC),
      loadImg(MASCOT_SOLO_SRC.Chiku),
      loadImg(MASCOT_SOLO_SRC.Anaya),
    ]).then(([bg, chikuImg, anayaImg]) => ({
      bg,
      cutouts: {
        Chiku: makeTransparentCutout(chikuImg, 540),
        Anaya: makeTransparentCutout(anayaImg, 540),
      },
    }));
  }
  return cachedAssetsPromise;
}

function easeOutCubic(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - t, 3);
}

function easeOutBack(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Wraps text WITHOUT truncating words or appending ellipses so every complete sentence shows in full. */
function wrapFullText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Auto-sizes font so the FULL complete sentence fits comfortably inside the board box without ever cutting off. */
function fitFullText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxHeight: number,
  startSize: number,
  minSize: number,
  weight = 'bold'
): { lines: string[]; fontSize: number; lineHeight: number } {
  for (let size = startSize; size >= minSize; size -= 2) {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    const lines = wrapFullText(ctx, text, maxWidth);
    const lineHeight = Math.round(size * 1.3);
    if (lines.length * lineHeight <= maxHeight) {
      return { lines, fontSize: size, lineHeight };
    }
  }
  ctx.font = `${weight} ${minSize}px system-ui, sans-serif`;
  return {
    lines: wrapFullText(ctx, text, maxWidth),
    fontSize: minSize,
    lineHeight: Math.round(minSize * 1.28),
  };
}

function drawSparklesAndConfetti(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  celebrate: boolean
) {
  const colors = ['#FBB03B', '#38BDF8', '#34D399', '#F472B6', '#A78BFA', '#F15A29'];
  const count = celebrate ? 34 : 10;
  for (let i = 0; i < count; i++) {
    const seed = i * 97.31;
    const x = (((seed * 13 + t * (celebrate ? 90 : 28) * (i % 2 === 0 ? 1 : -0.6)) % w) + w) % w;
    const y = celebrate
      ? (((seed * 7 + t * (140 + (i % 5) * 28)) % (h - 90)) + (h - 90)) % (h - 90)
      : 70 + ((seed * 5 + Math.sin(t * 2 + i) * 30) % (h * 0.55));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * (celebrate ? 4.5 : 1.4) + i);
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = celebrate ? 0.9 : 0.45 + 0.25 * Math.sin(t * 3 + i);
    if (celebrate) {
      ctx.fillRect(-5, -3, 10, 6);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawCharacter(
  ctx: CanvasRenderingContext2D,
  cutout: HTMLCanvasElement,
  centerX: number,
  bottomY: number,
  height: number,
  isSpeaking: boolean,
  t: number,
  slideOffsetX = 0,
  label?: string,
  accent?: string
) {
  const aspect = cutout.width / cutout.height;
  const bounce = isSpeaking ? -Math.abs(Math.sin(t * 8.2)) * 13 : Math.sin(t * 2.2) * 3;
  const breathe = 1 + Math.sin(t * 3.1) * 0.015;
  const scale = (isSpeaking ? 1.07 : 0.94) * breathe;
  const ch = height * scale;
  const cw = ch * aspect;
  const cx = centerX + slideOffsetX;

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, bottomY - 4, cw * 0.36, 13, 0, 0, Math.PI * 2);
  ctx.fillStyle = isSpeaking ? 'rgba(2, 132, 199, 0.28)' : 'rgba(15, 23, 42, 0.16)';
  ctx.fill();

  if (isSpeaking && accent) {
    const pulse = 1 + Math.sin(t * 10) * 0.08;
    const rad = Math.max(cw, ch) * 0.44 * pulse;
    const grad = ctx.createRadialGradient(
      cx,
      bottomY - ch * 0.48,
      rad * 0.2,
      cx,
      bottomY - ch * 0.48,
      rad
    );
    grad.addColorStop(0, `${accent}44`);
    grad.addColorStop(1, `${accent}00`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, bottomY - ch * 0.48, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!isSpeaking) ctx.globalAlpha = 0.88;
  ctx.drawImage(cutout, cx - cw / 2, bottomY - ch + bounce, cw, ch);
  ctx.restore();

  if (label) {
    ctx.save();
    ctx.font = 'bold 13px system-ui, sans-serif';
    const lw = Math.max(122, ctx.measureText(label).width + 24);
    drawRoundedRect(ctx, cx - lw / 2, bottomY + 4, lw, 25, 12);
    ctx.fillStyle = isSpeaking && accent ? accent : 'rgba(15, 23, 42, 0.78)';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, bottomY + 21);
    ctx.restore();
  }
}

export function renderMascotVideoFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  t: number,
  beats: AnimatedBeat[],
  lesson: Lesson,
  assets: LoadedVideoAssets,
  syllabusTitle?: string
) {
  const totalSec = getStoryboardDurationSec(beats);
  const clampedT = Math.max(0, Math.min(totalSec, t));
  const beat =
    beats.find((b) => clampedT >= b.startSec && clampedT < b.endSec) || beats[beats.length - 1];
  const localT = clampedT - beat.startSec;
  const enter = easeOutCubic(localT / 0.5);
  const pop = easeOutBack(Math.min(1, localT / 0.45));
  const revealed = localT >= beat.revealOffsetSec;
  const activeSpeaker: ActiveMascot =
    revealed && beat.revealSpeaker ? beat.revealSpeaker : beat.speaker;
  const activeMeta = TEACHER_STUDENT_META[activeSpeaker];

  // Exact full sentence spoken & shown on BOTH the board and bottom subtitle bar
  const spokenLine =
    beat.kind === 'fill_blank' && revealed && beat.fillBlank
      ? beat.fillBlank.studentLine
      : beat.kind === 'bonus_quiz' && revealed && beat.bonusQuiz
        ? beat.bonusQuiz.studentLine
        : beat.line;

  // 1. Animated sunlit classroom background
  const zoom = 1.03 + Math.sin(clampedT * 0.35) * 0.02;
  const panX = Math.sin(clampedT * 0.4) * 12;
  ctx.save();
  ctx.translate(width / 2 + panX, height / 2);
  ctx.scale(zoom, zoom);
  ctx.drawImage(assets.bg, -width / 2, -height / 2, width, height);
  ctx.restore();

  const vig = ctx.createLinearGradient(0, 0, 0, height);
  vig.addColorStop(0, 'rgba(6, 16, 46, 0.28)');
  vig.addColorStop(0.5, 'rgba(6, 16, 46, 0.06)');
  vig.addColorStop(1, 'rgba(6, 16, 46, 0.46)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  const isCelebrate =
    beat.kind === 'recap' ||
    ((beat.kind === 'fill_blank' || beat.kind === 'bonus_quiz') && revealed);
  drawSparklesAndConfetti(ctx, width, height, clampedT, isCelebrate);

  // Top Episode Stamp
  ctx.save();
  drawRoundedRect(ctx, 26, 18, 430, 38, 10);
  ctx.fillStyle = 'rgba(11, 27, 74, 0.88)';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText(
    `NATTON SkillX Junior · Day ${lesson.dayNumber} · Scene ${beat.index + 1}/${beats.length}`,
    42,
    42
  );

  if (syllabusTitle) {
    const label = syllabusTitle.slice(0, 36);
    ctx.font = '600 13px system-ui, sans-serif';
    const bw = Math.min(390, ctx.measureText(label).width + 28);
    drawRoundedRect(ctx, width - bw - 26, 18, bw, 38, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.fillStyle = '#0B1B4A';
    ctx.fillText(label, width - bw - 12, 42);
  }
  ctx.restore();

  // 2. Scene Board & Mascots
  if (beat.kind === 'fill_blank' && beat.fillBlank) {
    const fb = beat.fillBlank;
    const cardW = 810;
    const cardH = 330;
    const cardX = width / 2 - cardW / 2;
    const cardY = 100 + (1 - pop) * -32;

    ctx.save();
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.fillStyle = '#0F3D2E';
    ctx.shadowColor = 'rgba(6, 16, 46, 0.45)';
    ctx.shadowBlur = 24;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#9A6324';
    ctx.stroke();

    drawRoundedRect(ctx, cardX + 26, cardY + 22, 285, 34, 9);
    ctx.fillStyle = '#FBB03B';
    ctx.fill();
    ctx.fillStyle = '#0B1B4A';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('FILL IN THE BLANKS · TOPIC CHECK', cardX + 42, cardY + 44);

    const renderedSentence = revealed
      ? fb.sentence.replace(/_{3,}/g, ` [ ${fb.answer.toUpperCase()} ] `)
      : fb.sentence.replace(/_{3,}/g, ' ____________ ');
    const fitted = fitFullText(ctx, renderedSentence, cardW - 96, 148, 28, 17, 'bold');
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.font = `bold ${fitted.fontSize}px system-ui, sans-serif`;
    const startY = cardY + 135 - ((fitted.lines.length - 1) * fitted.lineHeight) / 2;
    fitted.lines.forEach((ln, idx) => {
      ctx.fillText(ln, width / 2, startY + idx * fitted.lineHeight);
    });

    if (!revealed) {
      const prog = Math.min(1, localT / Math.max(0.5, beat.revealOffsetSec));
      const bw = 420;
      drawRoundedRect(ctx, width / 2 - bw / 2, cardY + 250, bw, 14, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fill();
      drawRoundedRect(ctx, width / 2 - bw / 2, cardY + 250, Math.max(12, bw * (1 - prog)), 14, 7);
      ctx.fillStyle = '#FDE047';
      ctx.fill();
      ctx.fillStyle = '#FDE047';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillText('Think about the missing word...', width / 2, cardY + 292);
    } else {
      drawRoundedRect(ctx, width / 2 - 240, cardY + 240, 480, 52, 14);
      ctx.fillStyle = '#16A34A';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      const ansFit = fitFullText(ctx, `Answer: ${fb.answer}`, 450, 42, 22, 15, 'bold');
      ctx.font = `bold ${ansFit.fontSize}px system-ui, sans-serif`;
      ctx.fillText(ansFit.lines[0] || `Answer: ${fb.answer}`, width / 2, cardY + 273);
    }
    ctx.restore();

    drawCharacter(ctx, assets.cutouts.Chiku, 134, height - 116, 224, !revealed, clampedT, (1 - enter) * -80, 'Chiku · Teacher (Male)', TEACHER_STUDENT_META.Chiku.accent);
    drawCharacter(ctx, assets.cutouts.Anaya, width - 134, height - 116, 236, revealed, clampedT, (1 - enter) * 80, 'Anaya · Student (Female)', TEACHER_STUDENT_META.Anaya.accent);
  } else if (beat.kind === 'bonus_quiz' && beat.bonusQuiz) {
    const q = beat.bonusQuiz;
    const cardW = 820;
    const cardH = 398;
    const cardX = width / 2 - cardW / 2;
    const cardY = 74 + (1 - pop) * 28;

    ctx.save();
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.shadowColor = 'rgba(6, 16, 46, 0.35)';
    ctx.shadowBlur = 24;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#0284C7';
    ctx.stroke();

    drawRoundedRect(ctx, cardX, cardY, cardW, 52, 24);
    ctx.fillStyle = '#0B1B4A';
    ctx.fill();
    ctx.fillRect(cardX, cardY + 30, cardW, 22);
    ctx.fillStyle = '#38BDF8';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('BONUS VIDEO QUIZ  ·  DIFFERENT QUESTION', cardX + 26, cardY + 32);

    drawRoundedRect(ctx, cardX + cardW - 166, cardY + 11, 142, 30, 8);
    ctx.fillStyle = revealed ? '#16A34A' : '#FBB03B';
    ctx.fill();
    ctx.fillStyle = revealed ? '#FFFFFF' : '#0B1B4A';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(revealed ? 'ANSWER REVEALED' : 'THINK & PICK!', cardX + cardW - 95, cardY + 31);
    ctx.textAlign = 'left';

    const qFit = fitFullText(ctx, q.question, cardW - 56, 86, 23, 16, 'bold');
    ctx.fillStyle = '#0B1B4A';
    ctx.font = `bold ${qFit.fontSize}px system-ui, sans-serif`;
    qFit.lines.forEach((ln, i) => {
      ctx.fillText(ln, cardX + 28, cardY + 86 + i * qFit.lineHeight);
    });

    const optLabels = ['A', 'B', 'C', 'D'];
    const optW = (cardW - 76) / 2;
    const optH = 88;
    q.options.forEach((opt, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const ox = cardX + 28 + col * (optW + 20);
      const oy = cardY + 178 + row * (optH + 18);
      const isCorrect = revealed && i === q.correctIndex;
      const isDim = revealed && i !== q.correctIndex;

      drawRoundedRect(ctx, ox, oy, optW, optH, 14);
      ctx.fillStyle = isCorrect ? '#DCFCE7' : isDim ? '#F1F5F9' : '#F8FAFC';
      ctx.fill();
      ctx.lineWidth = isCorrect ? 4 : 2;
      ctx.strokeStyle = isCorrect ? '#16A34A' : isDim ? '#CBD5E1' : '#7DD3FC';
      ctx.stroke();

      drawRoundedRect(ctx, ox + 14, oy + 25, 38, 38, 10);
      ctx.fillStyle = isCorrect ? '#16A34A' : '#0B1B4A';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isCorrect ? '✓' : optLabels[i], ox + 33, oy + 50);
      ctx.textAlign = 'left';

      const oFit = fitFullText(ctx, opt, optW - 76, optH - 18, 17, 13, '600');
      ctx.fillStyle = isDim ? '#64748B' : '#0F172A';
      ctx.font = `600 ${oFit.fontSize}px system-ui, sans-serif`;
      const oStartY = oy + optH / 2 + 6 - ((oFit.lines.length - 1) * oFit.lineHeight) / 2;
      oFit.lines.forEach((ln, li) => {
        ctx.fillText(ln, ox + 64, oStartY + li * oFit.lineHeight);
      });
    });
    ctx.restore();

    drawCharacter(ctx, assets.cutouts.Chiku, 128, height - 116, 210, !revealed, clampedT, (1 - enter) * -70, 'Chiku · Teacher (Male)', TEACHER_STUDENT_META.Chiku.accent);
    drawCharacter(ctx, assets.cutouts.Anaya, width - 128, height - 116, 222, revealed, clampedT, (1 - enter) * 70, 'Anaya · Student (Female)', TEACHER_STUDENT_META.Anaya.accent);
  } else {
    // Topic & Sub-topic Classroom Scene:
    // Board displays the EXACT SAME COMPLETE SENTENCE as the subtitle below!
    const boardW = 730;
    const boardH = 310;
    const boardX = width / 2 - boardW / 2;
    const boardY = 92 + (1 - pop) * -26;

    ctx.save();
    drawRoundedRect(ctx, boardX, boardY, boardW, boardH, 24);
    ctx.fillStyle = '#0F3D2E';
    ctx.shadowColor = 'rgba(6, 16, 46, 0.42)';
    ctx.shadowBlur = 22;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#9A6324';
    ctx.stroke();

    // Stage / Sub-topic label on board
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FDE68A';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(beat.stage.toUpperCase(), width / 2, boardY + 42);

    // Subtle chalk divider
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(boardX + 60, boardY + 58);
    ctx.lineTo(boardX + boardW - 60, boardY + 58);
    ctx.stroke();

    // Exact same FULL COMPLETE sentence shown in subtitles!
    const fitted = fitFullText(ctx, spokenLine, boardW - 84, 200, 29, 17, 'bold');
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold ${fitted.fontSize}px system-ui, sans-serif`;
    const centerBlockY = boardY + 178 - ((fitted.lines.length - 1) * fitted.lineHeight) / 2;
    fitted.lines.forEach((ln, i) => {
      ctx.fillText(ln, width / 2, centerBlockY + i * fitted.lineHeight);
    });
    ctx.restore();

    const slideAmt = (1 - enter) * 100;
    const chikuSpeaking = beat.speaker === 'Chiku' || beat.kind === 'recap';
    const anayaSpeaking = beat.speaker === 'Anaya' || beat.kind === 'recap';

    drawCharacter(
      ctx,
      assets.cutouts.Chiku,
      148,
      height - 118,
      250,
      chikuSpeaking,
      clampedT,
      beat.kind === 'intro' ? -slideAmt : 0,
      'Chiku · Teacher (Male)',
      TEACHER_STUDENT_META.Chiku.accent
    );
    drawCharacter(
      ctx,
      assets.cutouts.Anaya,
      width - 148,
      height - 118,
      264,
      anayaSpeaking,
      clampedT,
      beat.kind === 'student_reply' ? slideAmt : 0,
      'Anaya · Student (Female)',
      TEACHER_STUDENT_META.Anaya.accent
    );
  }

  // 3. Full Complete Subtitle Strip (NEVER truncates words — auto-wraps cleanly!)
  ctx.save();
  ctx.font = '600 17px system-ui, sans-serif';
  const subMaxW = width - 360;
  const subFit = fitFullText(ctx, spokenLine, subMaxW, 64, 18, 13, '600');
  const stripH = Math.max(68, 28 + subFit.lines.length * subFit.lineHeight);
  const stripY = height - stripH - 16;

  drawRoundedRect(ctx, 26, stripY, width - 52, stripH, 14);
  ctx.fillStyle = 'rgba(6, 16, 46, 0.92)';
  ctx.fill();

  drawRoundedRect(ctx, 42, stripY + stripH / 2 - 14, 178, 28, 8);
  ctx.fillStyle = activeMeta.accent;
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    activeSpeaker === 'Chiku' ? 'Teacher · Male' : 'Student · Female',
    131,
    stripY + stripH / 2 + 5
  );
  ctx.textAlign = 'left';

  ctx.fillStyle = '#F8FAFC';
  ctx.font = `600 ${subFit.fontSize}px system-ui, sans-serif`;
  const subStartY =
    stripY + stripH / 2 + 5 - ((subFit.lines.length - 1) * subFit.lineHeight) / 2;
  subFit.lines.forEach((ln, i) => {
    ctx.fillText(ln, 236, subStartY + i * subFit.lineHeight);
  });

  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${formatVideoTime(clampedT)} / ${formatVideoTime(totalSec)}`,
    width - 42,
    stripY + stripH / 2 + 5
  );
  ctx.restore();
}

export async function exportMascotVideoBlob(params: {
  lesson: Lesson;
  scenes?: VideoScene[];
  syllabusTitle?: string;
  onProgress?: (pct: number) => void;
}): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
  const assets = await loadMascotVideoAssets();
  const beats = buildAnimatedStoryboard(params.lesson, params.scenes);
  const totalSec = getStoryboardDurationSec(beats);
  const width = 1280;
  const height = 720;
  const fps = 24;
  const totalFrames = Math.ceil(totalSec * fps);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const drawAt = (sec: number) =>
    renderMascotVideoFrame(ctx, width, height, sec, beats, params.lesson, assets, params.syllabusTitle);

  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    const codecs = ['avc1.42001f', 'avc1.420028', 'avc1.4d002a', 'avc1.640028'];
    let supported: VideoEncoderConfig | null = null;
    for (const codec of codecs) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width,
          height,
          bitrate: 2_600_000,
          framerate: fps,
        });
        if (res.supported) {
          supported = res.config || { codec, width, height, bitrate: 2_600_000, framerate: fps };
          break;
        }
      } catch {
        // try next codec profile
      }
    }

    if (supported) {
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: { codec: 'avc', width, height },
        fastStart: 'in-memory',
      });
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          throw err;
        },
      });
      encoder.configure(supported);

      const frameDurationUs = Math.round(1_000_000 / fps);
      for (let i = 0; i < totalFrames; i++) {
        drawAt(i / fps);
        const frame = new VideoFrame(canvas, {
          timestamp: i * frameDurationUs,
          duration: frameDurationUs,
        });
        encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
        frame.close();
        if (i % 12 === 0) {
          params.onProgress?.(Math.min(95, Math.round((i / totalFrames) * 95)));
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      await encoder.flush();
      encoder.close();
      muxer.finalize();
      params.onProgress?.(100);
      return { blob: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
    }
  }

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is not supported in this browser. Please use Chrome, Edge, or Safari.');
  }
  const mp4Type = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'].find((t) =>
    MediaRecorder.isTypeSupported(t)
  );
  const mimeType =
    mp4Type ||
    (MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm');
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_600_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });
  recorder.start();

  for (let i = 0; i < totalFrames; i++) {
    drawAt(i / fps);
    if (i % fps === 0) {
      params.onProgress?.(Math.min(96, Math.round((i / totalFrames) * 100)));
    }
    await new Promise((r) => setTimeout(r, 1000 / fps));
  }
  recorder.stop();
  const blob = await done;
  params.onProgress?.(100);
  return { blob, ext: mp4Type ? 'mp4' : 'webm' };
}
