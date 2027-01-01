import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import type { Chapter, Lesson, TwoHourSessionPlan } from '../types/curriculum.ts';
import { db } from './firebase.ts';

export type CourseTrackId = 'ai_explorer' | 'ai_creator';
export type CourseStageId =
  | 'basic_intro'
  | 'ai_tools'
  | 'python_foundations'
  | 'ai_creator_projects';

export interface CourseTrackMeta {
  id: CourseTrackId;
  order: 1 | 2;
  name: string;
  badge: string;
  subtitle: string;
  accentHex: string;
  stages: Array<{
    id: CourseStageId;
    label: string;
    chapterNumber: number;
    chapterName: string;
    description: string;
  }>;
}

export const COURSE_TRACKS: CourseTrackMeta[] = [
  {
    id: 'ai_explorer',
    order: 1,
    name: 'AI Explorer',
    badge: 'Track 1 · Finish First',
    subtitle: 'Basic Introduction to AI → Basic to Advanced AI Tools',
    accentHex: '#0284C7',
    stages: [
      {
        id: 'basic_intro',
        label: 'Basic Introduction',
        chapterNumber: 1,
        chapterName: 'AI Explorer — Basic Introduction to AI',
        description:
          'Start with clear foundations: what AI is, everyday smart systems, data & patterns, AI branches, and safe responsible usage.',
      },
      {
        id: 'ai_tools',
        label: 'Basic to Advanced AI Tools',
        chapterNumber: 2,
        chapterName: 'AI Explorer — Basic to Advanced AI Tools',
        description:
          'Progress step-by-step from beginner prompting and study tools to visual design, audio/video creation, and multi-step AI workflows.',
      },
    ],
  },
  {
    id: 'ai_creator',
    order: 2,
    name: 'AI Creator',
    badge: 'Track 2 · Starts After AI Explorer',
    subtitle: 'Python Foundations → Python + AI Creator Projects',
    accentHex: '#F15A29',
    stages: [
      {
        id: 'python_foundations',
        label: 'Python Foundations',
        chapterNumber: 3,
        chapterName: 'AI Creator — Python Programming Foundations',
        description:
          'Begin coding after completing AI Explorer: Python setup, variables, conditions, loops, lists, dictionaries, and functions.',
      },
      {
        id: 'ai_creator_projects',
        label: 'Python + AI Projects',
        chapterNumber: 4,
        chapterName: 'AI Creator — Python + AI Creator Projects',
        description:
          'Combine AI thinking with Python coding to build smart quiz apps, data analyzers, chatbots, recommenders, and a final showcase.',
      },
    ],
  },
];

export interface RoadmapDayTemplate {
  dayNumber: number;
  trackId: CourseTrackId;
  stageId: CourseStageId;
  chapterNumber: number;
  title: string;
  subtopic: string;
  learningObjective: string;
  hour1Title: string;
  hour1Focus: string;
  hour1Subtopics: string[];
  hour2Title: string;
  hour2Focus: string;
  hour2Subtopics: string[];
}

export const AI_COURSE_ROADMAP_DAYS: RoadmapDayTemplate[] = [
  // ---- TRACK 1: AI EXPLORER · STAGE 1: BASIC INTRODUCTION (Days 1–4) ----
  {
    dayNumber: 1,
    trackId: 'ai_explorer',
    stageId: 'basic_intro',
    chapterNumber: 1,
    title: 'What is Artificial Intelligence?',
    subtopic: 'Everyday AI, Human vs Machine Thinking, Smart Software vs Robots',
    learningObjective:
      'Define Artificial Intelligence in clear terms and spot everyday AI systems at home and school.',
    hour1Title: 'AI Basics & Real-World Examples',
    hour1Focus:
      'Introduce AI through familiar apps (voice helpers, maps, photo sorting, recommendations) and clarify AI software vs physical robots.',
    hour1Subtopics: ['What is AI?', 'Everyday AI around us', 'AI vs robots'],
    hour2Title: 'AI Scavenger Hunt & Discussion',
    hour2Focus:
      'Classify real devices as fixed-rule machines or AI-powered tools and sketch a classroom helper idea.',
    hour2Subtopics: ['Rule-based vs AI check', 'Spot 5 AI tools', 'Mini worksheet'],
  },
  {
    dayNumber: 2,
    trackId: 'ai_explorer',
    stageId: 'basic_intro',
    chapterNumber: 1,
    title: 'How Machines Learn: Data, Patterns & Training',
    subtopic: 'Data types, Training vs Testing, Pattern recognition',
    learningObjective:
      'Explain how AI learns patterns from labeled examples and why good data matters.',
    hour1Title: 'Data & Pattern Discovery',
    hour1Focus:
      'Walk through how text, images, and numbers become training examples for finding repeating clues.',
    hour1Subtopics: ['What is data?', 'Patterns & clues', 'Training vs testing'],
    hour2Title: 'Hands-On Pattern Sorting Lab',
    hour2Focus:
      'Run a guided sorting activity comparing clean vs messy examples and test predictions on new items.',
    hour2Subtopics: ['Example dataset activity', 'Spot wrong predictions', 'Quick quiz'],
  },
  {
    dayNumber: 3,
    trackId: 'ai_explorer',
    stageId: 'basic_intro',
    chapterNumber: 1,
    title: 'Core Branches of AI: ML, Vision, NLP & Speech',
    subtopic: 'Machine Learning, Computer Vision, Natural Language Processing, Speech AI',
    learningObjective:
      'Match real-world smart apps to the correct branch of Artificial Intelligence.',
    hour1Title: 'The 4 Big Branches of AI',
    hour1Focus:
      'Break down Machine Learning, Computer Vision, NLP, and Speech AI with relatable school and industry demos.',
    hour1Subtopics: ['Machine Learning', 'Computer Vision', 'NLP & Speech AI'],
    hour2Title: 'AI Branch Mapping Workshop',
    hour2Focus:
      'Map 10 popular tools (translators, face unlock, spam filters, captions) to their AI branch in teams.',
    hour2Subtopics: ['Branch classification lab', 'Team presentation', 'Topic check'],
  },
  {
    dayNumber: 4,
    trackId: 'ai_explorer',
    stageId: 'basic_intro',
    chapterNumber: 1,
    title: 'AI Safety, Ethics & Responsible Digital Habits',
    subtopic: 'Bias & Fairness, Privacy, Fact-checking AI outputs, Safe usage',
    learningObjective:
      'Practice safe, fair, and critical thinking when interacting with any AI system.',
    hour1Title: 'Ethics, Bias & Privacy Essentials',
    hour1Focus:
      'Discuss why AI can make mistakes, what personal details never to share, and how dataset bias appears.',
    hour1Subtopics: ['AI bias & fairness', 'Privacy protection', 'Deepfakes & truth checks'],
    hour2Title: 'Responsible AI Pledge & Case Debate',
    hour2Focus:
      'Evaluate school-friendly AI scenarios and draft a personal 5-point safe AI checklist.',
    hour2Subtopics: ['Scenario review', 'Fact-check practice', 'Module 1 recap'],
  },

  // ---- TRACK 1: AI EXPLORER · STAGE 2: BASIC TO ADVANCED AI TOOLS (Days 5–10) ----
  {
    dayNumber: 5,
    trackId: 'ai_explorer',
    stageId: 'ai_tools',
    chapterNumber: 2,
    title: 'Basic AI Prompting & Chat Assistants',
    subtopic: 'Clear instructions, Role-Context-Format formula, Iterative follow-ups',
    learningObjective:
      'Write clear, structured prompts to get accurate, age-appropriate help from AI assistants.',
    hour1Title: 'Prompt Engineering Foundations',
    hour1Focus:
      'Contrast weak vs strong prompts using the Role → Task → Context → Output Format pattern.',
    hour1Subtopics: ['Weak vs strong prompts', 'Role & context', 'Output formatting'],
    hour2Title: 'Live Prompt Lab & Refinement',
    hour2Focus:
      'Practice transforming vague questions into high-quality study prompts and verifying answers.',
    hour2Subtopics: ['3-round prompt upgrade', 'Accuracy check', 'Peer compare'],
  },
  {
    dayNumber: 6,
    trackId: 'ai_explorer',
    stageId: 'ai_tools',
    chapterNumber: 2,
    title: 'AI Writing, Study Notes & Research Tools',
    subtopic: 'Summarizing chapters, Brainstorming, Study flashcards, Citation checks',
    learningObjective:
      'Use AI writing and research helpers ethically to organize notes and revise smarter without copying.',
    hour1Title: 'Smart Note-Taking & Research Workflows',
    hour1Focus:
      'Show how to turn a topic into outlines, key terms, comparisons, and self-quiz flashcards.',
    hour1Subtopics: ['Chapter summaries', 'Concept mind-maps', 'Fact verification'],
    hour2Title: 'Build a Personal AI Study Pack',
    hour2Focus:
      'Create a structured revision sheet for a school topic and cross-check every key fact.',
    hour2Subtopics: ['Summary + Q&A cards', 'Rewrite in own words', 'Assignment task'],
  },
  {
    dayNumber: 7,
    trackId: 'ai_explorer',
    stageId: 'ai_tools',
    chapterNumber: 2,
    title: 'AI Image & Visual Design Tools',
    subtopic: 'Text-to-image prompts, Posters & infographics, Layout & visual editing',
    learningObjective:
      'Design clear, original educational posters and visuals using beginner-to-intermediate AI design tools.',
    hour1Title: 'Visual Prompting & Design Basics',
    hour1Focus:
      'Explain subject, style, lighting, color palette, and composition for clean educational graphics.',
    hour1Subtopics: ['Visual prompt parts', 'Poster layout basics', 'Design ethics'],
    hour2Title: 'Educational Poster Studio',
    hour2Focus:
      'Create an AI-assisted awareness poster for a science or AI Explorer topic and refine typography.',
    hour2Subtopics: ['Draft & generate visual', 'Add clean labels', 'Gallery share'],
  },
  {
    dayNumber: 8,
    trackId: 'ai_explorer',
    stageId: 'ai_tools',
    chapterNumber: 2,
    title: 'AI Presentation, Audio & Video Tools',
    subtopic: 'Slide deck helpers, Voiceovers, Storyboarding, Short explainer clips',
    learningObjective:
      'Combine slide, audio, and script tools to build a crisp multimedia topic presentation.',
    hour1Title: 'Storyboarding & Presentation AI',
    hour1Focus:
      'Structure a 5-slide explainer deck with clear headlines, visual cues, and concise narration.',
    hour1Subtopics: ['Slide flow planning', 'Voice & audio tools', 'Script timing'],
    hour2Title: 'Mini Explainer Deck Build',
    hour2Focus:
      'Assemble a polished topic deck with matching speaker script and rehearse a 2-minute pitch.',
    hour2Subtopics: ['Build 5 slides', 'Add narration notes', 'Quick presentation'],
  },
  {
    dayNumber: 9,
    trackId: 'ai_explorer',
    stageId: 'ai_tools',
    chapterNumber: 2,
    title: 'Advanced AI Workflows & Tool Chaining',
    subtopic: 'Multi-step prompts, Research-to-slide pipeline, Productivity helpers',
    learningObjective:
      'Chain two or more AI tools together in a structured workflow to solve complex school projects.',
    hour1Title: 'From Single Tool to Advanced Pipeline',
    hour1Focus:
      'Walk through chaining: Topic Research → Structured Outline → Visual Poster → Quiz Questions → Final Deck.',
    hour1Subtopics: ['Tool chaining concepts', 'Prompt templates', 'Quality review steps'],
    hour2Title: 'Build a Multi-Tool Workflow',
    hour2Focus:
      'Execute a complete 3-step AI pipeline on a real community or classroom challenge.',
    hour2Subtopics: ['Design 3-step chain', 'Output polishing', 'Review checklist'],
  },
  {
    dayNumber: 10,
    trackId: 'ai_explorer',
    stageId: 'ai_tools',
    chapterNumber: 2,
    title: 'AI Explorer Capstone & Track Completion Check',
    subtopic: 'End-to-end AI tools project, Final presentation, Readiness for AI Creator',
    learningObjective:
      'Demonstrate mastery of AI foundations and basic-to-advanced AI tools before moving into Python & AI Creator.',
    hour1Title: 'Capstone Finalization & Review',
    hour1Focus:
      'Review project rubrics, double-check factual accuracy, and polish final visuals/decks.',
    hour1Subtopics: ['Rubric check', 'Peer feedback', 'Track 1 recap'],
    hour2Title: 'AI Explorer Showcase & Assessment',
    hour2Focus:
      'Present finished AI Explorer projects and complete the graduation check to unlock AI Creator (Python).',
    hour2Subtopics: ['Live showcase', '2-level quiz check', 'Unlock Track 2'],
  },

  // ---- TRACK 2: AI CREATOR · STAGE 3: PYTHON FOUNDATIONS (Days 11–16) ----
  {
    dayNumber: 11,
    trackId: 'ai_creator',
    stageId: 'python_foundations',
    chapterNumber: 3,
    title: 'Introduction to Python & Coding Setup',
    subtopic: 'Why Python powers AI, print(), Comments, Running your first script',
    learningObjective:
      'Understand why Python is the top language for AI and write/run your first interactive script.',
    hour1Title: 'Welcome to AI Creator & Python',
    hour1Focus:
      'Connect AI Explorer concepts to how real AI systems are built using Python code and clean syntax.',
    hour1Subtopics: ['Why Python for AI?', 'Syntax & print()', 'Comments'],
    hour2Title: 'First Python Programs Lab',
    hour2Focus:
      'Write greeting cards, fun ASCII banners, and step-by-step output scripts.',
    hour2Subtopics: ['Write & run script', 'Fix syntax typos', 'Mini challenge'],
  },
  {
    dayNumber: 12,
    trackId: 'ai_creator',
    stageId: 'python_foundations',
    chapterNumber: 3,
    title: 'Variables, Data Types & User Input in Python',
    subtopic: 'Strings, Integers, Floats, Booleans, input(), Type conversion',
    learningObjective:
      'Store different types of data in Python variables and accept live input from users.',
    hour1Title: 'Variables & Core Data Types',
    hour1Focus:
      'Explain naming rules, str/int/float/bool types, and converting text input into numbers.',
    hour1Subtopics: ['Variables & naming', '4 core data types', 'input() & int()'],
    hour2Title: 'Interactive Profile & Calculator Lab',
    hour2Focus:
      'Build a student bio generator and a simple marks/percentage calculator using user input.',
    hour2Subtopics: ['Bio generator', 'Marks calculator', 'Debug practice'],
  },
  {
    dayNumber: 13,
    trackId: 'ai_creator',
    stageId: 'python_foundations',
    chapterNumber: 3,
    title: 'Operators & Decision Making (if / elif / else)',
    subtopic: 'Comparison operators, Logical AND/OR, Rule-based smart decisions',
    learningObjective:
      'Program smart decision branches in Python using comparisons and if/elif/else statements.',
    hour1Title: 'Logic & Conditional Branching',
    hour1Focus:
      'Connect rule-based AI logic to Python conditionals, indentation, and logical operators.',
    hour1Subtopics: ['Comparison operators', 'if / elif / else', 'and / or / not'],
    hour2Title: 'Build a Smart Decision Checker',
    hour2Focus:
      'Code a grade evaluator, weather advisor, or password strength checker in Python.',
    hour2Subtopics: ['Grade advisor script', 'Edge-case testing', 'Logic quiz'],
  },
  {
    dayNumber: 14,
    trackId: 'ai_creator',
    stageId: 'python_foundations',
    chapterNumber: 3,
    title: 'Loops & Automation (for & while)',
    subtopic: 'for loops, range(), while loops, Counters & repeating tasks',
    learningObjective:
      'Automate repetitive tasks efficiently using for and while loops in Python.',
    hour1Title: 'Understanding Loops & range()',
    hour1Focus:
      'Demonstrate how loops repeat instructions cleanly without copy-pasting code and how to stop safely.',
    hour1Subtopics: ['for & range()', 'while loops', 'Avoiding infinite loops'],
    hour2Title: 'Loop Automation Challenges',
    hour2Focus:
      'Create multiplication tables, countdown timers, and a number-guessing game.',
    hour2Subtopics: ['Table generator', 'Guessing game', 'Trace output'],
  },
  {
    dayNumber: 15,
    trackId: 'ai_creator',
    stageId: 'python_foundations',
    chapterNumber: 3,
    title: 'Lists, Dictionaries & Structured Data',
    subtopic: 'Lists, Indexing, Dictionaries, Key-value pairs, Simple datasets',
    learningObjective:
      'Organize real datasets in Python using lists and dictionaries for AI-style apps.',
    hour1Title: 'Collections for Real Data',
    hour1Focus:
      'Show how AI apps store student records, quiz banks, and product tags in lists and dicts.',
    hour1Subtopics: ['Lists & slicing', 'Dictionaries (key:value)', 'Looping collections'],
    hour2Title: 'Mini Student & Topic Dataset Lab',
    hour2Focus:
      'Store a small class dataset in Python and write code to add, search, and average records.',
    hour2Subtopics: ['Build dataset', 'Search & update', 'Mini task'],
  },
  {
    dayNumber: 16,
    trackId: 'ai_creator',
    stageId: 'python_foundations',
    chapterNumber: 3,
    title: 'Functions & Modular Problem Solving',
    subtopic: 'def keyword, Parameters, Return values, Clean reusable code',
    learningObjective:
      'Break bigger problems into clean, reusable Python functions with inputs and return values.',
    hour1Title: 'Designing Reusable Functions',
    hour1Focus:
      'Cover function definitions, parameters, return statements, and organizing readable code.',
    hour1Subtopics: ['def & parameters', 'return values', 'Code organization'],
    hour2Title: 'Refactor Into Functions Lab',
    hour2Focus:
      'Convert earlier quiz/calculator scripts into clean function-based modules and test them.',
    hour2Subtopics: ['Modular calculator', 'Test with new inputs', 'Quiz check'],
  },

  // ---- TRACK 2: AI CREATOR · STAGE 4: PYTHON + AI PROJECTS (Days 17–20) ----
  {
    dayNumber: 17,
    trackId: 'ai_creator',
    stageId: 'ai_creator_projects',
    chapterNumber: 4,
    title: 'Building Smart Logic Apps with Python',
    subtopic: 'Quiz engine, Study helper logic, Input validation & scoring',
    learningObjective:
      'Combine loops, dictionaries, and functions to build an interactive Python quiz & study app.',
    hour1Title: 'App Architecture & Design',
    hour1Focus:
      'Plan question storage, scoring logic, hints, and friendly error handling before coding.',
    hour1Subtopics: ['Plan app flow', 'Data structure design', 'Validation rules'],
    hour2Title: 'Code Your Interactive Quiz Engine',
    hour2Focus:
      'Build, test, and customize a working multi-question Python quiz with instant feedback.',
    hour2Subtopics: ['Write quiz app', 'Score summary', 'Peer test'],
  },
  {
    dayNumber: 18,
    trackId: 'ai_creator',
    stageId: 'ai_creator_projects',
    chapterNumber: 4,
    title: 'Data Analysis & Simple Prediction Logic in Python',
    subtopic: 'Sample dataset scoring, Sorting & averages, Rule-based prediction',
    learningObjective:
      'Analyze small datasets in Python and implement a simple recommendation or scoring rule.',
    hour1Title: 'Thinking Like a Data Scientist',
    hour1Focus:
      'Compute totals, averages, max/min, and simple threshold rules on real example data.',
    hour1Subtopics: ['Summary stats', 'Filtering data', 'Prediction rules'],
    hour2Title: 'Build a Mini Recommender Script',
    hour2Focus:
      'Write a Python book/movie/course recommender driven by user preferences and tag matching.',
    hour2Subtopics: ['Tag-match logic', 'Test user profiles', 'Output tuning'],
  },
  {
    dayNumber: 19,
    trackId: 'ai_creator',
    stageId: 'ai_creator_projects',
    chapterNumber: 4,
    title: 'AI Creator Project Build: Chatbot or Smart Assistant',
    subtopic: 'Intent matching, Keyword replies, Testing & debugging',
    learningObjective:
      'Create a working Python chatbot or smart school assistant using structured intent matching.',
    hour1Title: 'Chatbot Intents & Conversation Flow',
    hour1Focus:
      'Design user intents, keyword dictionaries, fallback replies, and multi-turn conversation loops.',
    hour1Subtopics: ['Intents & keywords', 'Fallback handling', 'Menu/help flow'],
    hour2Title: 'Build, Debug & Polish Project',
    hour2Focus:
      'Implement and test your personal AI Creator assistant with edge-case prompts.',
    hour2Subtopics: ['Code assistant', 'Debug responses', 'Prepare demo'],
  },
  {
    dayNumber: 20,
    trackId: 'ai_creator',
    stageId: 'ai_creator_projects',
    chapterNumber: 4,
    title: 'AI Creator Final Showcase & Graduation',
    subtopic: 'Live project demo, Code walkthrough, Next steps in AI & Python',
    learningObjective:
      'Present your completed Python + AI Creator project confidently and reflect on your full journey.',
    hour1Title: 'Demo Rehearsal & Code Review',
    hour1Focus:
      'Clean up code comments, verify live demos, and summarize lessons from AI Explorer through AI Creator.',
    hour1Subtopics: ['Demo checklist', 'Code walkthrough', 'Feedback round'],
    hour2Title: 'Final Showcase & Creator Assessment',
    hour2Focus:
      'Present projects to teachers/peers and complete the AI Creator final assessment.',
    hour2Subtopics: ['Live demo', 'Final Q&A', 'Course reflection'],
  },
];

export interface LessonTrackClassification {
  trackId: CourseTrackId;
  stageId: CourseStageId;
  trackLabel: string;
  stageLabel: string;
  stageOrder: number;
}

/**
 * Classifies any lesson (roadmap-seeded OR custom) into:
 *   Track 1: AI Explorer (Basic Introduction -> Basic to Advanced AI Tools)
 *   Track 2: AI Creator  (Python Foundations -> Python + AI Projects)
 */
export function classifyLessonTrack(
  lesson: Partial<Lesson>,
  chapter?: Partial<Chapter>
): LessonTrackClassification {
  const haystack = [
    chapter?.chapterName || '',
    lesson.chapterName || '',
    lesson.title || '',
    lesson.topicName || '',
    lesson.subtopic || '',
  ]
    .join(' ')
    .toLowerCase();

  // Explicit Python / coding / AI Creator indicators always belong in Track 2
  const isProject =
    /\b(chatbot|recommender|smart assistant|data analysis|prediction logic|final showcase|ai creator.*project|python.*project|mini ml)\b/.test(
      haystack
    );
  const isPython =
    /\b(python|variable|data type|loop|for loop|while loop|if[\s/]+elif|function|dictionary|dictionaries|coding setup|script|def |print\(|input\(|syntax)\b/.test(
      haystack
    );
  const isTools =
    /\b(prompt|tool|image tool|visual design|poster|canva|presentation tool|video tool|audio tool|voiceover|workflow|tool chaining|writing tool|study notes|research tool|chatgpt|gemini|capstone.*explorer)\b/.test(
      haystack
    );
  const isExplicitCreator = /\bai\s*creator\b/.test(haystack);
  const isExplicitExplorer = /\bai\s*explorer\b/.test(haystack);

  const explicitChapterNum = lesson.chapterNumber || chapter?.chapterNumber || 0;

  if (isExplicitCreator && isProject) {
    return {
      trackId: 'ai_creator',
      stageId: 'ai_creator_projects',
      trackLabel: 'AI Creator',
      stageLabel: 'Python + AI Projects',
      stageOrder: 4,
    };
  }
  if (isExplicitCreator || isPython || explicitChapterNum === 3 || explicitChapterNum >= 4) {
    const projectStage = isProject || explicitChapterNum >= 4;
    return {
      trackId: 'ai_creator',
      stageId: projectStage ? 'ai_creator_projects' : 'python_foundations',
      trackLabel: 'AI Creator',
      stageLabel: projectStage ? 'Python + AI Projects' : 'Python Foundations',
      stageOrder: projectStage ? 4 : 3,
    };
  }
  if (isProject && !isExplicitExplorer) {
    return {
      trackId: 'ai_creator',
      stageId: 'ai_creator_projects',
      trackLabel: 'AI Creator',
      stageLabel: 'Python + AI Projects',
      stageOrder: 4,
    };
  }
  if (isTools || explicitChapterNum === 2) {
    return {
      trackId: 'ai_explorer',
      stageId: 'ai_tools',
      trackLabel: 'AI Explorer',
      stageLabel: 'Basic → Advanced AI Tools',
      stageOrder: 2,
    };
  }

  return {
    trackId: 'ai_explorer',
    stageId: 'basic_intro',
    trackLabel: 'AI Explorer',
    stageLabel: 'Basic Introduction',
    stageOrder: 1,
  };
}

export function classifyChapterTrack(chapter: Chapter): LessonTrackClassification {
  return classifyLessonTrack({ chapterName: chapter.chapterName }, chapter);
}

/**
 * Seeds the complete ordered 20-Day AI Explorer -> AI Creator roadmap
 * into Firestore for a chosen class & subject WITHOUT overwriting any
 * existing custom lessons that already occupy a day number.
 */
export async function seedOrderedAICourseRoadmap(params: {
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  existingLessons: Lesson[];
  actor: { uid: string; name: string };
}): Promise<{ createdChapters: number; createdLessons: number; skippedDays: number }> {
  const { classId, className, subjectId, subjectName, existingLessons, actor } = params;
  const safeClass = classId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeSubj = subjectId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const syllabusId = `syl_roadmap_${safeClass}_${safeSubj}`.slice(0, 120);

  const existingDaySet = new Set(
    existingLessons
      .filter((l) => l.classId === classId && l.subjectId === subjectId)
      .map((l) => l.dayNumber)
  );

  const batch = writeBatch(db);

  // Create/update the roadmap syllabus record
  batch.set(
    doc(db, 'syllabi', syllabusId),
    {
      classId,
      subjectId,
      academicYear: '2026–2027',
      board: 'NATTON SkillX Junior',
      fileName: `${className.replace(/\s+/g, '_')}_AI_Explorer_to_AI_Creator_Roadmap.txt`,
      fileType: 'TXT',
      extractedSummary:
        'Ordered 20-day (2 hours/day) curriculum: Track 1 AI Explorer (Basic Introduction → Basic to Advanced AI Tools) completed first, followed by Track 2 AI Creator (Python Foundations → Python + AI Projects).',
      extractedContent: AI_COURSE_ROADMAP_DAYS.map(
        (d) =>
          `Day ${d.dayNumber} [${d.trackId === 'ai_explorer' ? 'AI Explorer' : 'AI Creator'}]: ${d.title} — H1: ${d.hour1Title} | H2: ${d.hour2Title}`
      ).join('\n'),
      totalChapters: 4,
      totalTopics: AI_COURSE_ROADMAP_DAYS.length,
      totalDays: AI_COURSE_ROADMAP_DAYS.length,
      teachingHoursPerWeek: 4,
      uploadedBy: actor.uid,
      status: 'analyzed',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Create the 4 ordered chapters (2 for AI Explorer, 2 for AI Creator)
  let createdChapters = 0;
  const chapterIdByNumber = new Map<number, string>();
  const chapterNameByNumber = new Map<number, string>();

  for (const track of COURSE_TRACKS) {
    for (const stage of track.stages) {
      const chapId = `chap_rm_${safeClass}_${stage.chapterNumber}`.slice(0, 120);
      chapterIdByNumber.set(stage.chapterNumber, chapId);
      chapterNameByNumber.set(stage.chapterNumber, stage.chapterName);
      const stageDays = AI_COURSE_ROADMAP_DAYS.filter((d) => d.chapterNumber === stage.chapterNumber);
      batch.set(
        doc(db, 'chapters', chapId),
        {
          syllabusId,
          classId,
          subjectId,
          chapterNumber: stage.chapterNumber,
          chapterName: stage.chapterName,
          description: stage.description,
          learningObjectives: stageDays.slice(0, 3).map((d) => d.learningObjective),
          expectedOutcomes: [
            track.id === 'ai_explorer'
              ? 'Complete AI Explorer hands-on activities before advancing to AI Creator.'
              : 'Build and demonstrate working Python + AI Creator code projects.',
          ],
          prerequisites:
            track.id === 'ai_explorer'
              ? 'No prior coding required.'
              : 'Complete Track 1 (AI Explorer) first.',
          difficulty:
            stage.id === 'basic_intro'
              ? 'Beginner'
              : stage.id === 'ai_tools'
                ? 'Basic → Advanced'
                : stage.id === 'python_foundations'
                  ? 'Coding Foundation'
                  : 'Advanced Projects',
          estimatedDays: stageDays.length,
          orderIndex: stage.chapterNumber,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      createdChapters += 1;
    }
  }

  let createdLessons = 0;
  let skippedDays = 0;

  for (const day of AI_COURSE_ROADMAP_DAYS) {
    if (existingDaySet.has(day.dayNumber)) {
      skippedDays += 1;
      continue;
    }
    const lessonId = `les_rm_${safeClass}_d${day.dayNumber}`.slice(0, 120);
    const chapterId = chapterIdByNumber.get(day.chapterNumber) || `chap_rm_${safeClass}_1`;
    const chapterName = chapterNameByNumber.get(day.chapterNumber) || 'AI Explorer';
    const sessionPlan: TwoHourSessionPlan = {
      hour1: {
        title: day.hour1Title,
        durationMinutes: 60,
        focus: day.hour1Focus,
        subtopics: day.hour1Subtopics,
      },
      hour2: {
        title: day.hour2Title,
        durationMinutes: 60,
        focus: day.hour2Focus,
        subtopics: day.hour2Subtopics,
      },
    };
    const trackLabel = day.trackId === 'ai_explorer' ? 'AI Explorer' : 'AI Creator';
    const weekendDay = day.dayNumber % 2 === 1 ? 'Saturday' : 'Sunday';
    const weekNum = Math.ceil(day.dayNumber / 2);

    batch.set(doc(db, 'lessons', lessonId), {
      syllabusId,
      classId,
      subjectId,
      chapterId,
      chapterName,
      chapterNumber: day.chapterNumber,
      topicName: day.title,
      subtopic: day.subtopic,
      dayNumber: day.dayNumber,
      scheduledDate: `Week ${weekNum} · ${weekendDay} (2 hrs)`,
      title: day.title,
      learningObjective: day.learningObjective,
      practicalActivity: {
        teachingStatus: 'on_process',
        sessionPlan,
      },
      status: 'published',
      pptStatus: 'pending',
      videoStatus: 'pending',
      assignmentStatus: 'pending',
      versionNumber: 1,
      updatedBy: actor.uid,
      updatedByName: actor.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void subjectName;
    void trackLabel;
    createdLessons += 1;
  }

  await batch.commit();
  return { createdChapters, createdLessons, skippedDays };
}
