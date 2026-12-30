import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { Lesson, MascotPose, MascotSpeaker, VideoScene } from '../types/curriculum.ts';
import { detectTopicArtTheme, drawAnimatedTopicStage } from './mascotSceneArt.ts';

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
    // Dynamic YouTube Animated Storytelling fallback built directly from the lesson's exact hook, story, examples, topic & sub-topics
    const introLine = ensureCompleteSentence(
      lesson.hook
        ? `Hey friends! Welcome to our story! ${lesson.hook}`
        : `Hey friends! One bright morning, Anaya discovered a fun mystery all about ${topicTitle}`
    );
    draft.push({
      kind: 'intro',
      durationSec: estimateBeatDurationSec(introLine, false),
      revealOffsetSec: 99,
      speaker: 'Chiku',
      pose: 'wave',
      stage: `Story Opening · Day ${lesson.dayNumber}`,
      onScreenText: introLine,
      line: introLine,
    });

    const wonderLine = ensureCompleteSentence(
      lesson.thinkingQuestion
        ? `Whoa, Chiku! ${lesson.thinkingQuestion}`
        : `Whoa, Chiku! How does ${topicTitle} actually work in our everyday life?`
    );
    draft.push({
      kind: 'student_reply',
      durationSec: estimateBeatDurationSec(wonderLine, false),
      revealOffsetSec: 99,
      speaker: 'Anaya',
      pose: 'point',
      stage: 'Anaya Wonders',
      onScreenText: wonderLine,
      line: wonderLine,
    });

    const storyLine = ensureCompleteSentence(
      lesson.story ||
        lesson.simplerExplanation ||
        lesson.definition ||
        `That is when Chiku smiled and began the story of ${topicTitle}, which helps smart tools solve real-world problems`
    );
    draft.push({
      kind: 'explain',
      durationSec: estimateBeatDurationSec(storyLine, false),
      revealOffsetSec: 99,
      speaker: 'Chiku',
      pose: 'demo',
      stage: `The Story: ${topicTitle}`,
      onScreenText: storyLine,
      line: storyLine,
    });

    subtopics.forEach((st, idx) => {
      const matchFeature = lesson.keyFeatures?.[idx];
      const matchExample = lesson.examples?.[idx];
      const storyLead =
        idx === 0
          ? `First in our adventure, they explored ${st}.`
          : idx === 1
            ? `Next, Chiku pointed to ${st}.`
            : `Then, Anaya spotted ${st} in action!`;
      const detail = matchExample?.description
        ? `${matchExample.title} shows this clearly because ${matchExample.description}`
        : matchFeature?.description ||
          lesson.recap?.[idx] ||
          `It plays a super important part in making ${topicTitle} come alive`;
      const line = ensureCompleteSentence(`${storyLead} ${detail}`);
      draft.push({
        kind: 'explain',
        durationSec: estimateBeatDurationSec(line, false),
        revealOffsetSec: 99,
        speaker: 'Chiku',
        pose: 'show',
        stage: `Story Chapter ${idx + 1}: ${st}`,
        onScreenText: line,
        line,
      });

      if (idx === 0 && matchExample?.title) {
        const reactLine = ensureCompleteSentence(
          `Oh, I get it now! That is just like ${matchExample.title} that we see every day`
        );
        draft.push({
          kind: 'student_reply',
          durationSec: estimateBeatDurationSec(reactLine, false),
          revealOffsetSec: 99,
          speaker: 'Anaya',
          pose: 'point',
          stage: 'Anaya Connects the Clues',
          onScreenText: reactLine,
          line: reactLine,
        });
      }
    });

    const fb = pickTopicFillBlank(lesson);
    const fbPrompt = `Pause the story and guess! Fill in the blank: ${fb.sentence.replace(/_{3,}/g, 'blank')}`;
    const fbDur = estimateBeatDurationSec(fbPrompt, true);
    draft.push({
      kind: 'fill_blank',
      durationSec: fbDur,
      revealOffsetSec: fbDur * 0.54,
      speaker: 'Chiku',
      revealSpeaker: 'Anaya',
      pose: 'show',
      stage: 'Pause & Guess · Blanks',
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
      stage: 'Bonus Story Quiz',
      onScreenText: bq.question,
      line: bq.question,
      bonusQuiz: bq,
    });

    const recapLine = ensureCompleteSentence(
      `And that is how Anaya mastered ${topicTitle}! Great adventure, friends—now try your assignment and both Basic and Advanced quizzes`
    );
    draft.push({
      kind: 'recap',
      durationSec: estimateBeatDurationSec(recapLine, false),
      revealOffsetSec: 99,
      speaker: 'Chiku',
      pose: 'celebrate',
      stage: 'Happy Ending & Recap',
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

  const tilt = isSpeaking ? Math.sin(t * 6.5) * 0.032 : Math.sin(t * 1.8) * 0.01;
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
  ctx.translate(cx, bottomY + bounce);
  ctx.rotate(tilt);
  ctx.drawImage(cutout, -cw / 2, -ch, cw, ch);
  ctx.restore();

  // Animated talking waveform bars floating beside active speaker!
  if (isSpeaking && accent) {
    ctx.save();
    const isLeftSide = centerX < 640;
    const wx = isLeftSide ? cx + cw * 0.34 : cx - cw * 0.34 - 30;
    const wy = bottomY - ch * 0.66;
    drawRoundedRect(ctx, wx - 6, wy - 18, 42, 36, 10);
    ctx.fillStyle = 'rgba(11, 27, 74, 0.88)';
    ctx.fill();
    for (let bi = 0; bi < 4; bi++) {
      const barH = 6 + Math.abs(Math.sin(t * 12 + bi * 1.15)) * 18;
      ctx.fillStyle = accent;
      drawRoundedRect(ctx, wx + bi * 8, wy - barH / 2, 5, barH, 2);
      ctx.fill();
    }
    ctx.restore();
  }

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

  // Scene chapter progress dots along top bar for real animation-video pacing
  ctx.save();
  const dotCount = beats.length;
  const dotSpacing = Math.min(28, 280 / Math.max(1, dotCount));
  const dotsStartX = width / 2 - ((dotCount - 1) * dotSpacing) / 2;
  beats.forEach((b, di) => {
    const dx = dotsStartX + di * dotSpacing;
    const dy = 37;
    const isActive = di === beat.index;
    const isDone = di < beat.index;
    ctx.beginPath();
    ctx.arc(dx, dy, isActive ? 7 + Math.sin(clampedT * 8) * 1.2 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = isActive
      ? '#FBB03B'
      : isDone
        ? '#34D399'
        : b.kind === 'fill_blank' || b.kind === 'bonus_quiz'
          ? 'rgba(253, 224, 71, 0.65)'
          : 'rgba(255, 255, 255, 0.45)';
    ctx.fill();
    if (isActive) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  });
  ctx.restore();

  // 2. Scene Board, Topic Cartoon Animation Stage & Mascots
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
    // Cinematic YouTube Animated Storytelling Framing:
    // Large hero animated story window + clean matching narration board + expressive mascots with speech pointers!
    const artW = 470;
    const artH = 342;
    const stageTotalW = 876;
    const stageX = width / 2 - stageTotalW / 2;
    const stageY = 76 + (1 - pop) * -22;
    const boardX = stageX + artW + 16;
    const boardW = stageTotalW - artW - 16;
    const boardH = artH;

    // Gentle moving warm sunbeams behind the story stage
    ctx.save();
    const beamGrad = ctx.createRadialGradient(width / 2, 160, 40, width / 2, 160, 460);
    beamGrad.addColorStop(0, 'rgba(253, 224, 71, 0.16)');
    beamGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = beamGrad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    const sceneSubtopics = extractSubtopics(lesson);
    const themeText = `${beat.stage} ${spokenLine} ${lesson.topicName || lesson.title || ''}`;
    const artTheme = detectTopicArtTheme(themeText);

    drawAnimatedTopicStage(
      ctx,
      stageX,
      stageY,
      artW,
      artH,
      clampedT,
      artTheme,
      beat.stage,
      sceneSubtopics
    );

    // YouTube-style Episode Title Slate ribbon on Opening Scene
    if (beat.kind === 'intro') {
      ctx.save();
      drawRoundedRect(ctx, stageX + 16, stageY + artH - 64, artW - 32, 48, 12);
      ctx.fillStyle = 'rgba(251, 176, 59, 0.96)';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#0B1B4A';
      ctx.textAlign = 'center';
      const titleFit = fitFullText(
        ctx,
        `★ A CHIKU & ANAYA STORY: ${(lesson.topicName || lesson.title).toUpperCase()} ★`,
        artW - 54,
        36,
        15,
        10,
        'bold'
      );
      ctx.font = `bold ${titleFit.fontSize}px system-ui, sans-serif`;
      ctx.fillText(titleFit.lines[0] || lesson.title, stageX + artW / 2, stageY + artH - 35);
      ctx.restore();
    } else if (beat.kind === 'recap') {
      ctx.save();
      drawRoundedRect(ctx, stageX + 16, stageY + artH - 64, artW - 32, 48, 12);
      ctx.fillStyle = 'rgba(22, 163, 74, 0.96)';
      ctx.fill();
      ctx.strokeStyle = '#DCFCE7';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillText('★ STORY COMPLETE! GREAT JOB! ★', stageX + artW / 2, stageY + artH - 34);
      ctx.restore();
    }

    // Sleek comic Storybook Narration Board matching the FULL subtitle sentence word-for-word
    ctx.save();
    drawRoundedRect(ctx, boardX, stageY, boardW, boardH, 24);
    ctx.fillStyle = activeSpeaker === 'Anaya' ? '#2E1065' : '#0F3D2E';
    ctx.shadowColor = 'rgba(6, 16, 46, 0.46)';
    ctx.shadowBlur = 24;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 8;
    ctx.strokeStyle = activeSpeaker === 'Anaya' ? '#C4B5FD' : '#FBB03B';
    ctx.stroke();

    // Small comic speech pointer triangle facing the speaking character!
    ctx.fillStyle = activeSpeaker === 'Anaya' ? '#2E1065' : '#0F3D2E';
    ctx.beginPath();
    if (activeSpeaker === 'Anaya') {
      ctx.moveTo(boardX + boardW - 34, stageY + boardH - 2);
      ctx.lineTo(boardX + boardW - 6, stageY + boardH + 22);
      ctx.lineTo(boardX + boardW - 68, stageY + boardH - 2);
    } else {
      ctx.moveTo(boardX + 34, stageY + boardH - 2);
      ctx.lineTo(boardX - 4, stageY + boardH + 22);
      ctx.lineTo(boardX + 68, stageY + boardH - 2);
    }
    ctx.closePath();
    ctx.fill();

    // Story chapter badge inside board
    drawRoundedRect(ctx, boardX + 20, stageY + 18, boardW - 40, 30, 8);
    ctx.fillStyle = activeSpeaker === 'Anaya' ? 'rgba(196, 181, 253, 0.2)' : 'rgba(251, 176, 59, 0.2)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = activeSpeaker === 'Anaya' ? '#DDD6FE' : '#FDE68A';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(
      `${activeSpeaker === 'Anaya' ? 'ANAYA SAYS' : 'NARRATOR · CHIKU'}  ·  ${beat.stage.toUpperCase().slice(0, 22)}`,
      boardX + boardW / 2,
      stageY + 38
    );

    // Exact same FULL COMPLETE sentence shown in subtitles, with smooth kinetic highlight progress!
    const fitted = fitFullText(ctx, spokenLine, boardW - 50, 232, 24, 15, 'bold');
    const totalWords = Math.max(1, spokenLine.split(/\s+/).filter(Boolean).length);
    const beatProg = Math.max(0, Math.min(1, localT / Math.max(1, beat.durationSec * 0.86)));
    const activeWordIdx = Math.floor(beatProg * totalWords);
    let globalWord = 0;

    ctx.font = `bold ${fitted.fontSize}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    const centerBlockY = stageY + 184 - ((fitted.lines.length - 1) * fitted.lineHeight) / 2;
    fitted.lines.forEach((ln, li) => {
      const lineWords = ln.split(/\s+/).filter(Boolean);
      const lineW = ctx.measureText(ln).width;
      let wx = boardX + boardW / 2 - lineW / 2;
      const wy = centerBlockY + li * fitted.lineHeight;
      lineWords.forEach((word, wi) => {
        const isCurrent = globalWord === activeWordIdx;
        const isSpoken = globalWord < activeWordIdx;
        const piece = wi < lineWords.length - 1 ? `${word} ` : word;
        const pw = ctx.measureText(piece).width;
        if (isCurrent) {
          drawRoundedRect(ctx, wx - 3, wy - fitted.fontSize * 0.85, pw + 2, fitted.fontSize * 1.12, 5);
          ctx.fillStyle = activeSpeaker === 'Anaya' ? 'rgba(167, 139, 250, 0.45)' : 'rgba(251, 176, 59, 0.38)';
          ctx.fill();
        }
        ctx.fillStyle = isCurrent ? '#FDE047' : isSpoken ? '#FFFFFF' : 'rgba(241, 245, 249, 0.88)';
        ctx.fillText(piece, wx, wy);
        wx += pw;
        globalWord += 1;
      });
    });

    // Subtle storytelling progress ribbon inside board bottom
    const barW = boardW - 60;
    drawRoundedRect(ctx, boardX + 30, stageY + boardH - 26, barW, 6, 3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fill();
    drawRoundedRect(ctx, boardX + 30, stageY + boardH - 26, Math.max(8, barW * beatProg), 6, 3);
    ctx.fillStyle = activeSpeaker === 'Chiku' ? '#38BDF8' : '#C084FC';
    ctx.fill();
    ctx.restore();

    const slideAmt = (1 - enter) * 100;
    const chikuSpeaking = beat.speaker === 'Chiku' || beat.kind === 'recap';
    const anayaSpeaking = beat.speaker === 'Anaya' || beat.kind === 'recap';

    drawCharacter(
      ctx,
      assets.cutouts.Chiku,
      118,
      height - 118,
      244,
      chikuSpeaking,
      clampedT,
      beat.kind === 'intro' ? -slideAmt : 0,
      'Chiku · Storyteller',
      TEACHER_STUDENT_META.Chiku.accent
    );
    drawCharacter(
      ctx,
      assets.cutouts.Anaya,
      width - 118,
      height - 118,
      258,
      anayaSpeaking,
      clampedT,
      beat.kind === 'student_reply' ? slideAmt : 0,
      'Anaya · Student',
      TEACHER_STUDENT_META.Anaya.accent
    );
  }

  // Soft animated scene-cut wipe flash between scenes
  if (localT < 0.25 && beat.index > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 255, 255, ${(1 - localT / 0.25) * 0.28})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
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

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

interface VoiceClipResult {
  buffer: AudioBuffer | null;
  error?: string;
  fatalStatus?: number;
}

async function fetchVoiceoverClip(
  speaker: ActiveMascot,
  text: string,
  decodeCtx: AudioContext
): Promise<VoiceClipResult> {
  const payload = { text: cleanText(text).slice(0, 800), speaker };
  if (!payload.text) return { buffer: null };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errMsg = data?.error || `Voiceover request failed (${res.status}).`;
        if (res.status === 404 || res.status === 401 || res.status === 403) {
          return { buffer: null, error: errMsg, fatalStatus: res.status };
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 450));
          continue;
        }
        return { buffer: null, error: errMsg };
      }
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (!data?.audioBase64) {
        return { buffer: null, error: 'Voiceover service returned empty audio.' };
      }
      const wavBuffer = base64ToArrayBuffer(data.audioBase64);
      const decoded = await decodeCtx.decodeAudioData(wavBuffer.slice(0));
      return { buffer: decoded };
    } catch (err) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      return {
        buffer: null,
        error: err instanceof Error ? err.message : 'Failed to fetch voiceover clip.',
      };
    }
  }
  return { buffer: null };
}

interface ExportTimelineAudio {
  beats: AnimatedBeat[];
  audioBuffer: AudioBuffer | null;
  hasVoiceover: boolean;
  voiceoverWarning?: string;
}

async function buildVoiceoverTimeline(
  baseBeats: AnimatedBeat[],
  onStatus?: (label: string) => void,
  onProgress?: (pct: number) => void
): Promise<ExportTimelineAudio> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    return {
      beats: baseBeats,
      audioBuffer: null,
      hasVoiceover: false,
      voiceoverWarning: 'Web Audio API unavailable in this browser; exported video has no audio.',
    };
  }

  interface PendingSegment {
    beatIdx: number;
    role: 'main' | 'reveal';
    speaker: ActiveMascot;
    text: string;
    buffer: AudioBuffer | null;
  }

  const segments: PendingSegment[] = [];
  baseBeats.forEach((beat, beatIdx) => {
    segments.push({
      beatIdx,
      role: 'main',
      speaker: beat.speaker,
      text: beat.line,
      buffer: null,
    });
    if (beat.revealSpeaker && (beat.kind === 'fill_blank' || beat.kind === 'bonus_quiz')) {
      const answerLine =
        beat.kind === 'fill_blank' && beat.fillBlank
          ? beat.fillBlank.studentLine
          : beat.kind === 'bonus_quiz' && beat.bonusQuiz
            ? beat.bonusQuiz.studentLine
            : '';
      if (answerLine) {
        segments.push({
          beatIdx,
          role: 'reveal',
          speaker: beat.revealSpeaker,
          text: answerLine,
          buffer: null,
        });
      }
    }
  });

  const decodeCtx = new AudioCtx();
  let completed = 0;
  let successCount = 0;
  let fatalError: string | undefined;
  let lastError: string | undefined;

  try {
    // Probe first clip so static deploys without /api/ai/tts fail fast instead of spamming requests
    if (segments.length > 0) {
      onStatus?.(`Generating voiceover 1/${segments.length}...`);
      const first = await fetchVoiceoverClip(segments[0].speaker, segments[0].text, decodeCtx);
      segments[0].buffer = first.buffer;
      if (first.buffer) successCount += 1;
      else {
        lastError = first.error;
        if (first.fatalStatus) fatalError = first.error;
      }
      completed = 1;
      onProgress?.(Math.min(42, Math.round((completed / segments.length) * 42)));
    }

    if (!fatalError && segments.length > 1) {
      const concurrency = 3;
      let nextIdx = 1;
      const workers = Array.from({ length: Math.min(concurrency, segments.length - 1) }, async () => {
        while (nextIdx < segments.length && !fatalError) {
          const i = nextIdx;
          nextIdx += 1;
          const seg = segments[i];
          const res = await fetchVoiceoverClip(seg.speaker, seg.text, decodeCtx);
          seg.buffer = res.buffer;
          if (res.buffer) {
            successCount += 1;
          } else {
            lastError = res.error;
            if (res.fatalStatus) fatalError = res.error;
          }
          completed += 1;
          onStatus?.(`Generating voiceover ${completed}/${segments.length}...`);
          onProgress?.(Math.min(42, Math.round((completed / segments.length) * 42)));
        }
      });
      await Promise.all(workers);
    }
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  if (successCount === 0) {
    return {
      beats: baseBeats,
      audioBuffer: null,
      hasVoiceover: false,
      voiceoverWarning:
        fatalError ||
        lastError ||
        'Could not generate voiceover audio. Video was exported silently.',
    };
  }

  // Re-time every beat directly from ACTUAL decoded spoken audio length so no sentence is ever cut off!
  const placedClips: Array<{ startSec: number; buffer: AudioBuffer; addChirp: boolean }> = [];
  const leadPad = 0.2;
  const tailPause = 0.55;
  const thinkPause = 1.05;

  let cursor = 0;
  const syncedBeats: AnimatedBeat[] = baseBeats.map((beat, idx) => {
    const mainSeg = segments.find((s) => s.beatIdx === idx && s.role === 'main');
    const revealSeg = segments.find((s) => s.beatIdx === idx && s.role === 'reveal');
    const startSec = Number(cursor.toFixed(3));

    if (revealSeg) {
      const mainDur = mainSeg?.buffer
        ? mainSeg.buffer.duration
        : Math.max(3.5, beat.revealOffsetSec - leadPad - thinkPause);
      if (mainSeg?.buffer) {
        placedClips.push({
          startSec: startSec + leadPad,
          buffer: mainSeg.buffer,
          addChirp: true,
        });
      }
      const revealOffsetSec = Number((leadPad + mainDur + thinkPause).toFixed(3));
      const revDur = revealSeg.buffer ? revealSeg.buffer.duration : 2.8;
      if (revealSeg.buffer) {
        placedClips.push({
          startSec: startSec + revealOffsetSec,
          buffer: revealSeg.buffer,
          addChirp: false,
        });
      }
      const durationSec = Number((revealOffsetSec + revDur + tailPause).toFixed(3));
      const endSec = Number((startSec + durationSec).toFixed(3));
      cursor = endSec;
      return {
        ...beat,
        startSec,
        endSec,
        durationSec,
        revealOffsetSec,
      };
    } else {
      const mainDur = mainSeg?.buffer
        ? mainSeg.buffer.duration
        : Math.max(3.5, beat.durationSec - leadPad - tailPause);
      if (mainSeg?.buffer) {
        placedClips.push({
          startSec: startSec + leadPad,
          buffer: mainSeg.buffer,
          addChirp: beat.speaker === 'Chiku',
        });
      }
      const durationSec = Number((leadPad + mainDur + tailPause).toFixed(3));
      const endSec = Number((startSec + durationSec).toFixed(3));
      cursor = endSec;
      return {
        ...beat,
        startSec,
        endSec,
        durationSec,
        revealOffsetSec: durationSec,
      };
    }
  });

  const totalSec = getStoryboardDurationSec(syncedBeats);
  const targetSampleRate = 48000;
  const totalSamples = Math.max(targetSampleRate, Math.ceil((totalSec + 0.15) * targetSampleRate));
  const offline = new OfflineAudioContext(1, totalSamples, targetSampleRate);

  for (const clip of placedClips) {
    if (clip.addChirp) {
      const chirpStart = Math.max(0, clip.startSec - 0.12);
      const osc = offline.createOscillator();
      const gain = offline.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(480, chirpStart);
      osc.frequency.exponentialRampToValueAtTime(720, chirpStart + 0.055);
      gain.gain.setValueAtTime(0.045, chirpStart);
      gain.gain.exponentialRampToValueAtTime(0.0008, chirpStart + 0.085);
      osc.connect(gain);
      gain.connect(offline.destination);
      osc.start(chirpStart);
      osc.stop(chirpStart + 0.095);
    }

    const src = offline.createBufferSource();
    src.buffer = clip.buffer;
    src.connect(offline.destination);
    src.start(clip.startSec);
  }

  const audioBuffer = await offline.startRendering();
  const partialWarning =
    successCount < segments.length
      ? `Generated ${successCount} of ${segments.length} voiceover clips; some scenes may be quiet.`
      : undefined;

  return {
    beats: syncedBeats,
    audioBuffer,
    hasVoiceover: true,
    voiceoverWarning: partialWarning,
  };
}

async function findSupportedAacConfig(
  preferredRate: number
): Promise<{ config: AudioEncoderConfig; numberOfChannels: number; sampleRate: number } | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return null;
  const candidates: Array<{ sampleRate: number; numberOfChannels: number; bitrate: number }> = [
    { sampleRate: preferredRate, numberOfChannels: 1, bitrate: 96_000 },
    { sampleRate: preferredRate, numberOfChannels: 2, bitrate: 128_000 },
    { sampleRate: 44100, numberOfChannels: 1, bitrate: 96_000 },
    { sampleRate: 44100, numberOfChannels: 2, bitrate: 128_000 },
  ];
  for (const c of candidates) {
    try {
      const cfg: AudioEncoderConfig = {
        codec: 'mp4a.40.2',
        sampleRate: c.sampleRate,
        numberOfChannels: c.numberOfChannels,
        bitrate: c.bitrate,
      };
      const res = await AudioEncoder.isConfigSupported(cfg);
      if (res.supported) {
        return {
          config: res.config || cfg,
          numberOfChannels: c.numberOfChannels,
          sampleRate: c.sampleRate,
        };
      }
    } catch {
      // try next AAC config
    }
  }
  return null;
}

async function resampleMonoBuffer(source: AudioBuffer, targetRate: number): Promise<Float32Array> {
  if (source.sampleRate === targetRate) {
    return source.getChannelData(0);
  }
  const length = Math.max(1, Math.ceil(source.duration * targetRate));
  const offline = new OfflineAudioContext(1, length, targetRate);
  const src = offline.createBufferSource();
  src.buffer = source;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

export async function exportMascotVideoBlob(params: {
  lesson: Lesson;
  scenes?: VideoScene[];
  syllabusTitle?: string;
  onProgress?: (pct: number) => void;
  onStatus?: (label: string) => void;
}): Promise<{ blob: Blob; ext: 'mp4' | 'webm'; hasVoiceover: boolean; voiceoverWarning?: string }> {
  params.onStatus?.('Preparing classroom scenes...');
  const assets = await loadMascotVideoAssets();
  const baseBeats = buildAnimatedStoryboard(params.lesson, params.scenes);

  // 1. Synthesize real Male Teacher (Chiku) & Female Student (Anaya) voiceovers and sync scene durations!
  const timeline = await buildVoiceoverTimeline(baseBeats, params.onStatus, params.onProgress);
  const beats = timeline.beats;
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

  const hasWebCodecsVideo = typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  let supportedVideo: VideoEncoderConfig | null = null;
  if (hasWebCodecsVideo) {
    const codecs = ['avc1.42001f', 'avc1.420028', 'avc1.4d002a', 'avc1.640028'];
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
          supportedVideo = res.config || { codec, width, height, bitrate: 2_600_000, framerate: fps };
          break;
        }
      } catch {
        // try next codec profile
      }
    }
  }

  const supportedAac =
    supportedVideo && timeline.audioBuffer
      ? await findSupportedAacConfig(timeline.audioBuffer.sampleRate)
      : null;

  // Path A: Fast offline H.264 + AAC MP4 muxing (includes voiceover!)
  // Only skip Path A when we have voiceover audio AND AudioEncoder AAC is unsupported, so MediaRecorder can still capture the audio!
  const canUseWebCodecs = Boolean(supportedVideo && (!timeline.audioBuffer || supportedAac));
  if (canUseWebCodecs && supportedVideo) {
    params.onStatus?.(
      supportedAac ? 'Encoding MP4 with voiceover...' : 'Encoding MP4 video...'
    );
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width, height },
      ...(supportedAac
        ? {
            audio: {
              codec: 'aac',
              numberOfChannels: supportedAac.numberOfChannels,
              sampleRate: supportedAac.sampleRate,
            },
          }
        : {}),
      fastStart: 'in-memory',
    });

    let fatalEncodeError: unknown = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        fatalEncodeError = err;
      },
    });
    videoEncoder.configure(supportedVideo);

    let audioEncoder: AudioEncoder | null = null;
    if (supportedAac && timeline.audioBuffer) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          fatalEncodeError = err;
        },
      });
      audioEncoder.configure(supportedAac.config);

      const pcmMono = await resampleMonoBuffer(timeline.audioBuffer, supportedAac.sampleRate);
      const chunkFrames = 1024;
      const numCh = supportedAac.numberOfChannels;
      const sr = supportedAac.sampleRate;

      for (let offset = 0; offset < pcmMono.length; offset += chunkFrames) {
        if (fatalEncodeError) throw fatalEncodeError;
        const frames = Math.min(chunkFrames, pcmMono.length - offset);
        const slice = pcmMono.subarray(offset, offset + frames);
        const planar = new Float32Array(frames * numCh);
        for (let ch = 0; ch < numCh; ch++) {
          planar.set(slice, ch * frames);
        }
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: sr,
          numberOfFrames: frames,
          numberOfChannels: numCh,
          timestamp: Math.round((offset / sr) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
        if (offset % (chunkFrames * 64) === 0) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      await audioEncoder.flush();
      audioEncoder.close();
    }

    const basePct = timeline.audioBuffer ? 44 : 4;
    const frameDurationUs = Math.round(1_000_000 / fps);
    for (let i = 0; i < totalFrames; i++) {
      if (fatalEncodeError) throw fatalEncodeError;
      drawAt(i / fps);
      const frame = new VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      if (i % 12 === 0) {
        const encPct = Math.round((i / totalFrames) * (96 - basePct));
        params.onProgress?.(Math.min(96, basePct + encPct));
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();
    if (fatalEncodeError) throw fatalEncodeError;
    muxer.finalize();
    params.onProgress?.(100);
    return {
      blob: new Blob([target.buffer], { type: 'video/mp4' }),
      ext: 'mp4',
      hasVoiceover: Boolean(supportedAac),
      voiceoverWarning: timeline.voiceoverWarning,
    };
  }

  // Path B: Real-time MediaRecorder with combined canvas video + voiceover audio stream
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is not supported in this browser. Please use Chrome, Edge, or Safari.');
  }
  params.onStatus?.(
    timeline.audioBuffer ? 'Recording video with voiceover...' : 'Recording video...'
  );

  const mp4Type = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
  ].find((t) => MediaRecorder.isTypeSupported(t));
  const webmType = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ].find((t) => MediaRecorder.isTypeSupported(t));
  const mimeType = mp4Type || webmType || 'video/webm';

  const videoStream = canvas.captureStream(fps);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  let recAudioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  let attachedAudio = false;

  if (timeline.audioBuffer) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      recAudioCtx = new AudioCtx();
      await recAudioCtx.resume().catch(() => {});
      const dest = recAudioCtx.createMediaStreamDestination();
      audioSource = recAudioCtx.createBufferSource();
      audioSource.buffer = timeline.audioBuffer;
      audioSource.connect(dest);
      const audioTracks = dest.stream.getAudioTracks();
      if (audioTracks.length > 0) {
        combinedTracks.push(...audioTracks);
        attachedAudio = true;
      }
    }
  }

  const stream = new MediaStream(combinedTracks);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_600_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });

  drawAt(0);
  recorder.start(200);
  if (audioSource && attachedAudio) {
    audioSource.start(0);
  }

  const basePct = timeline.audioBuffer ? 44 : 4;
  const startMs = performance.now();
  while (true) {
    const elapsed = (performance.now() - startMs) / 1000;
    if (elapsed >= totalSec) break;
    drawAt(elapsed);
    params.onProgress?.(Math.min(97, basePct + Math.round((elapsed / totalSec) * (97 - basePct))));
    await new Promise((r) => setTimeout(r, 1000 / fps));
  }
  drawAt(totalSec);

  if (audioSource) {
    try {
      audioSource.stop();
    } catch {
      // already stopped
    }
  }
  recorder.stop();
  const blob = await done;
  if (recAudioCtx) {
    await recAudioCtx.close().catch(() => {});
  }
  params.onProgress?.(100);
  return {
    blob,
    ext: mp4Type ? 'mp4' : 'webm',
    hasVoiceover: attachedAudio,
    voiceoverWarning: timeline.voiceoverWarning,
  };
}

