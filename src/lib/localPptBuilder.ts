import type { Lesson, PptContent } from '../types/curriculum.ts';
import type { SlideVisualKey } from './slideVisuals.ts';

function pickVisualKey(text: string, fallback: SlideVisualKey): SlideVisualKey {
  const lower = text.toLowerCase();
  if (/camera|vision|pixel|photo|face|image|object detection/.test(lower)) return 'vision';
  if (/voice|speech|sound|mic|speaker|audio|language|nlp|caption/.test(lower)) return 'speech';
  if (/data|dataset|train|label|pattern|sort|classif|machine learning|ml/.test(lower)) return 'ml_data';
  if (/robot|drone|sensor|motor|self-driving|automat/.test(lower)) return 'robotics';
  if (/prompt|chatbot|generative|genai|create|art|music|write/.test(lower)) return 'genai';
  if (/safety|privacy|bias|fair|ethic|responsible|deepfake|security/.test(lower)) return 'ethics';
  return fallback;
}

function cleanStr(val: unknown, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : '';
  return s || fallback;
}

/** Builds a complete 16-slide lesson-grounded PPT deck locally when /api/ai/generate-ppt is unavailable (HTTP 404). */
export function buildLocalPptSlides(params: {
  className: string;
  subjectName: string;
  chapterName?: string;
  chapterTopics?: string[];
  mode?: 'day' | 'chapter';
  lesson: Partial<Lesson>;
}): { slides: PptContent['slides'] } {
  const l = params.lesson || {};
  const topic = cleanStr(l.topicName || l.title, 'Today’s Lesson');
  const chapter = cleanStr(params.chapterName || l.chapterName, params.subjectName);
  const subtopic = cleanStr(l.subtopic, '');
  const subtopicList = subtopic
    .split(/[,;\n|•]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const dayNum = Number(l.dayNumber || 1);
  const isChapter = params.mode === 'chapter' && (params.chapterTopics?.length || 0) > 0;

  const hook = cleanStr(
    l.hook,
    `Have you ever wondered how smart everyday tools handle ${topic} so quickly?`
  );
  const story = cleanStr(
    l.story,
    `Before tools could help with ${topic}, people had to do every step slowly by hand. Today we explore the story behind ${topic} and how it makes life easier.`
  );
  const definition = cleanStr(
    l.definition,
    `${topic} is an important concept in ${params.subjectName} that helps us understand and solve real-world problems step by step.`
  );
  const simpler = cleanStr(
    l.simplerExplanation,
    `Think of ${topic} like a helpful classmate who follows clear clues to give the right answer.`
  );
  const detailed = cleanStr(
    l.detailedExplanation,
    `${topic} combines clear rules, careful observation, and smart examples so students can apply the idea confidently in class and at home.`
  );
  const analogy = cleanStr(
    l.analogy,
    `Just like organizing a school bag by subject makes homework faster, ${topic} organizes ideas so tasks become simpler.`
  );

  const features = Array.isArray(l.keyFeatures) && l.keyFeatures.length > 0
    ? l.keyFeatures
    : subtopicList.map((st) => ({
        title: st,
        description: `Core part of ${topic} practiced in Day ${dayNum}.`,
      }));

  const examples = Array.isArray(l.examples) && l.examples.length > 0
    ? l.examples
    : [
        { title: `Everyday ${topic}`, description: `Spotting ${topic} inside common home and school tools.` },
        { title: `Smart Helper`, description: `How modern apps apply ${topic} to save time.` },
      ];

  const ex1 = examples[0];
  const ex2 = examples[1] || examples[0];

  const keyTerms = Array.isArray(l.keyTerms) && l.keyTerms.length > 0
    ? l.keyTerms
    : [{ term: topic, definition }];

  const applications = Array.isArray(l.applications) && l.applications.length > 0
    ? l.applications
    : [`Helpful in school learning projects about ${topic}.`, `Used in everyday smart apps and home devices.`];

  const misconceptions = Array.isArray(l.misconceptions) && l.misconceptions.length > 0
    ? l.misconceptions
    : [
        {
          myth: `${topic} only works for computer engineers.`,
          truth: `Students can understand and use ${topic} through simple everyday examples.`,
        },
        {
          myth: `Tools using ${topic} never make mistakes.`,
          truth: `Humans still need to check, guide, and test results carefully.`,
        },
      ];

  const recap = Array.isArray(l.recap) && l.recap.length > 0
    ? l.recap
    : [
        `${topic} solves a clear everyday problem.`,
        `Core idea: ${definition}`,
        `Real-life example: ${ex1.title}`,
        `Always think critically and test what you build.`,
      ];

  const practical = l.practicalActivity;
  const topicVisual = pickVisualKey(`${topic} ${subtopic} ${definition} ${examples.map((e) => e.title).join(' ')}`, 'concept');

  const q1 = `In your own words, how would you define "${topic}"?`;
  const q2 = `How does the example "${ex1.title}" show ${topic} in action?`;
  const q3 = `Name one key feature or sub-topic of ${topic} and explain why it matters.`;
  const q4 = `Which common myth about ${topic} did we bust today, and what is the real truth?`;
  const q5 = `Imagine designing a helpful school tool using "${topic}". What problem would it solve?`;

  const slides: PptContent['slides'] = [
    {
      slideNumber: 1,
      title: isChapter ? `${chapter}` : `Day ${dayNum}: ${topic}`,
      layoutType: 'cover',
      bullets: isChapter
        ? [
            `${params.className} · ${params.subjectName}`,
            ...(params.chapterTopics || []).slice(0, 4),
          ]
        : [
            `${params.className} · ${params.subjectName}`,
            `Chapter: ${chapter}`,
            subtopic ? `Sub-topics: ${subtopic}` : `Story, Definition, Examples & Activity`,
            `Includes 5 Ask-the-Class Questions + Answer Key`,
          ],
      visualCue: `NATTON SkillX Junior classroom slide deck for ${topic}`,
      speakerNotes: `Welcome students to Day ${dayNum}: ${topic}.`,
      takeaway: `Today we explore the story, meaning, and real-world uses of ${topic}.`,
      imageKey: topicVisual,
    },
    {
      slideNumber: 2,
      title: `The Story Behind ${topic}`,
      layoutType: 'story',
      bullets: [hook, story],
      visualCue: 'Everyday classroom story introducing why this topic matters',
      speakerNotes: 'Read the story first before revealing the textbook definition.',
      takeaway: `Every big idea starts by solving a real everyday problem.`,
      imageKey: 'story',
    },
    {
      slideNumber: 3,
      title: `What Is ${topic}? (Detailed Definition)`,
      layoutType: 'definition',
      bullets: [
        `Definition: ${definition}`,
        `In Simple Words: ${simpler}`,
        `Everyday Analogy: ${analogy}`,
      ],
      visualCue: `Clear student-friendly definition of ${topic}`,
      speakerNotes: 'Pause to let students repeat the key meaning in their own words.',
      takeaway: definition,
      imageKey: 'definition',
    },
    {
      slideNumber: 4,
      title: `How ${topic} Works`,
      layoutType: 'concept',
      bullets: [
        detailed.slice(0, 220),
        ...features.slice(0, 3).map((f) => `${f.title}: ${f.description}`),
      ],
      visualCue: `Step-by-step breakdown of ${topic}`,
      speakerNotes: 'Walk through each key feature one by one.',
      takeaway: `Breaking ${topic} into clear parts makes it easy to master.`,
      imageKey: topicVisual,
    },
    {
      slideNumber: 5,
      title: `Real-World Example 1: ${ex1.title}`,
      layoutType: 'example',
      bullets: [
        ex1.description,
        `Connection: This shows how ${topic} helps solve a familiar task clearly and quickly.`,
      ],
      visualCue: `Everyday cartoon scene of ${ex1.title}`,
      speakerNotes: 'Ask if any student has seen or used this example at home or school.',
      takeaway: `${ex1.title} brings ${topic} to life outside the textbook.`,
      imageKey: pickVisualKey(`${ex1.title} ${ex1.description}`, 'examples'),
    },
    {
      slideNumber: 6,
      title: `Real-World Example 2: ${ex2.title}`,
      layoutType: 'example',
      bullets: [
        ex2.description,
        `Think: How is this example similar to or different from ${ex1.title}?`,
      ],
      visualCue: `Second real-world scenario showing ${topic}`,
      speakerNotes: 'Compare Example 1 and Example 2 with the class.',
      takeaway: `${topic} appears across many different tools we use every day.`,
      imageKey: pickVisualKey(`${ex2.title} ${ex2.description}`, 'examples'),
    },
    {
      slideNumber: 7,
      title: 'Ask the Class (Part 1: Q1 & Q2)',
      layoutType: 'question',
      bullets: [
        `Q1: ${q1}`,
        `Q2: ${q2}`,
        'Discuss with your partner — answers will be revealed at the end of the slides.',
      ],
      visualCue: 'Pause and let students share ideas before continuing',
      speakerNotes: 'Do not reveal the answers yet — they are on Slide 15.',
      takeaway: 'Answers will be revealed at the end of the slides.',
      imageKey: 'question',
    },
    {
      slideNumber: 8,
      title: 'Key Terms & Deeper Meanings',
      layoutType: 'definition',
      bullets: keyTerms.slice(0, 4).map((t) => `${t.term}: ${t.definition}`),
      visualCue: 'Key vocabulary board for today’s topic',
      speakerNotes: 'Highlight bold terms students should remember for their quiz.',
      takeaway: `Knowing key terms helps you explain ${topic} clearly.`,
      imageKey: 'definition',
    },
    {
      slideNumber: 9,
      title: `More Applications of ${topic}`,
      layoutType: 'example',
      bullets: applications.slice(0, 4),
      visualCue: `Where ${topic} helps people in daily life and future jobs`,
      speakerNotes: 'Invite students to add one more application from their own life.',
      takeaway: `Understanding ${topic} opens doors across school and real-world careers.`,
      imageKey: topicVisual,
    },
    {
      slideNumber: 10,
      title: 'Myths vs Facts',
      layoutType: 'concept',
      bullets: misconceptions
        .slice(0, 3)
        .map((m) => `Myth: ${m.myth}  →  Fact: ${m.truth}`),
      visualCue: 'Separating common myths from real facts',
      speakerNotes: 'Ask students which myth surprised them the most.',
      takeaway: 'Always check facts instead of guessing how smart tools work.',
      imageKey: 'ethics',
    },
    {
      slideNumber: 11,
      title: 'Ask the Class (Part 2: Q3 & Q4)',
      layoutType: 'question',
      bullets: [
        `Q3: ${q3}`,
        `Q4: ${q4}`,
        'Raise your hand when ready — answers are at the end of the deck.',
      ],
      visualCue: 'Class check-in before the recap',
      speakerNotes: 'Encourage multiple students to answer before moving on.',
      takeaway: 'Answers will be revealed at the end of the slides.',
      imageKey: 'question',
    },
    {
      slideNumber: 12,
      title: 'Bonus Challenge Question (Q5)',
      layoutType: 'question',
      bullets: [
        `Q5: ${q5}`,
        'Work in pairs for 2 minutes and share your creative idea!',
      ],
      visualCue: 'Creative group challenge for today’s lesson',
      speakerNotes: 'Reward creative, practical answers from every group.',
      takeaway: 'Answers will be revealed at the end of the slides.',
      imageKey: 'question',
    },
    {
      slideNumber: 13,
      title: 'Chapter Recap & Key Takeaways',
      layoutType: 'recap',
      bullets: recap.slice(0, 5),
      visualCue: `Summary checklist for Day ${dayNum}: ${topic}`,
      speakerNotes: 'Do a quick choral recap with the entire class.',
      takeaway: `Remember the story, definition, and examples of ${topic}!`,
      imageKey: topicVisual,
    },
    {
      slideNumber: 14,
      title: practical?.title || 'Hands-On Activity & Assignment',
      layoutType: 'activity',
      bullets: practical
        ? [
            `Objective: ${practical.objective}`,
            ...(practical.steps || []).slice(0, 3),
            `Expected Outcome: ${practical.expectedOutcome}`,
          ]
        : [
            `Draw or write one real-world example of ${topic} you spotted this week.`,
            `Explain how it helps people in 2–3 simple sentences.`,
            `Complete today’s Day ${dayNum} Assignment and both Basic & Advanced Quizzes.`,
          ],
      visualCue: 'Hands-on classroom or home mini-challenge',
      speakerNotes: 'Remind students about completing their day-wise assignment.',
      takeaway: 'Practice makes every new concept easy to remember.',
      imageKey: 'activity',
    },
    {
      slideNumber: 15,
      title: 'Answer Key (Part 1: Q1 & Q2)',
      layoutType: 'answer_key',
      bullets: [
        `A1: ${definition} (${simpler})`,
        `A2: ${ex1.title} demonstrates ${topic} because ${ex1.description}`,
      ],
      visualCue: 'Reveal answers for Slide 7 (Q1 & Q2)',
      speakerNotes: 'Review student answers warmly and reinforce key words.',
      takeaway: 'Compare your ideas with these key points!',
      imageKey: 'definition',
    },
    {
      slideNumber: 16,
      title: 'Answer Key (Part 2: Q3, Q4 & Q5)',
      layoutType: 'answer_key',
      bullets: [
        `A3: ${features[0] ? `${features[0].title} — ${features[0].description}` : `Key parts of ${topic} work together to solve problems clearly.`}`,
        `A4: Fact: ${misconceptions[0]?.truth || `Humans guide and check how ${topic} is used.`}`,
        `A5: Sample idea: A helpful school tool using ${topic} could organize tasks, explain tricky steps, and help students verify their answers responsibly.`,
      ],
      visualCue: 'Reveal answers for Slides 11–12 (Q3, Q4 & Q5)',
      speakerNotes: 'Celebrate great effort and wrap up the lesson.',
      takeaway: 'Great job completing today’s interactive slide deck!',
      imageKey: 'examples',
    },
  ];

  return { slides };
}

export type LocalPptResult = { slides: PptContent['slides'] };
