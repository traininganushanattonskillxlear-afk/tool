import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import {
  getAssignmentBandLabel,
  hasTwoLevelAssignment,
  resolveAssignmentForBand,
} from './assignmentLevels.ts';
import type {
  AnswerKey,
  Assignment,
  Lesson,
  PptContent,
  VideoContent,
  WeeklyWorksheet,
} from '../types/curriculum.ts';
import {
  resolveSlideVisualKey,
  SLIDE_VISUAL_LIBRARY,
  type SlideVisualKey,
} from './slideVisuals.ts';

const LOGO_URL = '/assets/aistudio/skillx_junior_aa8762b5.png';
const dataUriCache = new Map<string, string | null>();

function safeDownloadName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'lesson';
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = safeDownloadName(fileName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image blob.'));
    reader.readAsDataURL(blob);
  });
}

async function fetchAsDataUri(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;
  if (dataUriCache.has(url)) return dataUriCache.get(url) ?? null;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      dataUriCache.set(url, null);
      return null;
    }
    const blob = await res.blob();
    const uri = await blobToDataUri(blob);
    dataUriCache.set(url, uri.startsWith('data:image/') ? uri : null);
    return dataUriCache.get(url) ?? null;
  } catch {
    dataUriCache.set(url, null);
    return null;
  }
}

async function getCompanyLogoDataUri(): Promise<string | null> {
  return fetchAsDataUri(LOGO_URL);
}

async function getSlideImageDataUri(key: SlideVisualKey): Promise<string | null> {
  const src = SLIDE_VISUAL_LIBRARY[key]?.src;
  if (!src) return null;
  return fetchAsDataUri(src);
}

function normalizePptImageDataUri(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:image\/(png|jpeg|jpg|gif);base64,(.+)$/is);
  if (!match) return null;
  const mime = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
  const payload = match[2].replace(/\s+/g, '');
  if (!payload) return null;
  return `data:image/${mime};base64,${payload}`;
}

function addWrappedText(
  doc: jsPDF,
  text: string,
  x: number,
  yRef: { y: number },
  maxWidth: number,
  lineHeight = 6
) {
  const safe = String(text || '').trim();
  if (!safe) return;
  const lines = doc.splitTextToSize(safe, maxWidth) as string[];
  for (const line of lines) {
    if (yRef.y > 275) {
      doc.addPage();
      yRef.y = 20;
    }
    doc.text(line, x, yRef.y);
    yRef.y += lineHeight;
  }
}

function addSectionHeader(doc: jsPDF, label: string, yRef: { y: number }) {
  if (yRef.y > 260) {
    doc.addPage();
    yRef.y = 20;
  }
  yRef.y += 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(11, 27, 74);
  doc.text(label, 16, yRef.y);
  yRef.y += 2;
  doc.setDrawColor(2, 132, 199);
  doc.setLineWidth(0.5);
  doc.line(16, yRef.y, 194, yRef.y);
  yRef.y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
}

function addPdfBanner(
  doc: jsPDF,
  logoDataUri: string | null,
  kicker: string,
  title: string,
  accentRgb: [number, number, number] = [0, 168, 232],
  subtitle?: string
) {
  doc.setFillColor(11, 27, 74);
  doc.rect(0, 0, 210, subtitle ? 35 : 34, 'F');
  doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.rect(0, subtitle ? 33.5 : 32.5, 210, 1.5, 'F');
  if (logoDataUri) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(149, 5, 45, 22, 2.5, 2.5, 'F');
      doc.addImage(logoDataUri, 'PNG', 151, 6, 41, 20);
    } catch {
      // ignore image embedding issue
    }
  }
  doc.setTextColor(125, 211, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(kicker, 16, 12);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14.5);
  doc.text(title.slice(0, 48), 16, subtitle ? 20.5 : 23);
  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(226, 232, 240);
    doc.text(subtitle, 16, 28);
  }
}

export async function buildTheoryPdfBytes(
  lesson: Lesson,
  className: string,
  subjectName: string
): Promise<Uint8Array> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logoDataUri = await getCompanyLogoDataUri();
  const yRef = { y: 43 };

  addPdfBanner(
    doc,
    logoDataUri,
    `NATTON SKILLX JUNIOR  |  ${className}  ·  ${subjectName}  ·  DAY ${lesson.dayNumber}`,
    lesson.title || 'Lesson Theory'
  );

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(10);
  if (lesson.chapterName) {
    addWrappedText(doc, `Chapter: ${lesson.chapterName}`, 16, yRef, 178, 5.5);
  }
  if (lesson.learningObjective) {
    addWrappedText(doc, `Learning Objective: ${lesson.learningObjective}`, 16, yRef, 178, 5.5);
  }

  if (lesson.hook) {
    addSectionHeader(doc, '1. Real-World Hook', yRef);
    addWrappedText(doc, lesson.hook, 16, yRef, 178);
  }
  if (lesson.story) {
    addSectionHeader(doc, '2. Story & Situation', yRef);
    addWrappedText(doc, lesson.story, 16, yRef, 178);
  }
  if (lesson.thinkingQuestion) {
    addSectionHeader(doc, '3. Thinking Question', yRef);
    addWrappedText(doc, lesson.thinkingQuestion, 16, yRef, 178);
  }
  if (lesson.conceptIntro) {
    addSectionHeader(doc, '4. Connect to the Concept', yRef);
    addWrappedText(doc, lesson.conceptIntro, 16, yRef, 178);
  }
  if (lesson.definition) {
    addSectionHeader(doc, '5. Simple Definition', yRef);
    doc.setFont('helvetica', 'bold');
    addWrappedText(doc, lesson.definition, 16, yRef, 178);
    doc.setFont('helvetica', 'normal');
  }
  if (lesson.detailedExplanation) {
    addSectionHeader(doc, '6. Detailed Explanation', yRef);
    addWrappedText(doc, lesson.detailedExplanation, 16, yRef, 178);
  }
  if (lesson.simplerExplanation) {
    addSectionHeader(doc, "Let's Make It Simpler", yRef);
    addWrappedText(doc, lesson.simplerExplanation, 16, yRef, 178);
  }
  if (lesson.keyFeatures?.length) {
    addSectionHeader(doc, '7. Key Features', yRef);
    for (const f of lesson.keyFeatures) {
      addWrappedText(doc, `• ${f.title}: ${f.description}`, 16, yRef, 178);
    }
  }
  if (lesson.examples?.length) {
    addSectionHeader(doc, '8. Real-Life Examples', yRef);
    for (const ex of lesson.examples) {
      addWrappedText(doc, `• ${ex.title}: ${ex.description}`, 16, yRef, 178);
    }
  }
  if (lesson.analogy) {
    addSectionHeader(doc, '9. Everyday Analogy', yRef);
    addWrappedText(doc, lesson.analogy, 16, yRef, 178);
  }
  if (lesson.applications?.length) {
    addSectionHeader(doc, '10. Real-World Applications', yRef);
    for (const app of lesson.applications) {
      addWrappedText(doc, `• ${app}`, 16, yRef, 178);
    }
  }
  if (lesson.misconceptions?.length) {
    addSectionHeader(doc, '11. Common Misconceptions', yRef);
    for (const m of lesson.misconceptions) {
      addWrappedText(doc, `Myth: ${m.myth}`, 16, yRef, 178);
      addWrappedText(doc, `Truth: ${m.truth}`, 16, yRef, 178);
      yRef.y += 2;
    }
  }
  if (lesson.keyTerms?.length) {
    addSectionHeader(doc, '12. Important Terms', yRef);
    for (const t of lesson.keyTerms) {
      addWrappedText(doc, `• ${t.term}: ${t.definition}`, 16, yRef, 178);
    }
  }
  if (lesson.recap?.length) {
    addSectionHeader(doc, '13. What Did We Learn Today? (Recap)', yRef);
    for (const r of lesson.recap) {
      addWrappedText(doc, `• ${r}`, 16, yRef, 178);
    }
  }
  if (lesson.thinkAboutIt?.length) {
    addSectionHeader(doc, '14. Think About It', yRef);
    for (const q of lesson.thinkAboutIt) {
      addWrappedText(doc, `• ${q}`, 16, yRef, 178);
    }
  }

  return new Uint8Array(doc.output('arraybuffer'));
}

export async function buildQuizPdfBytes(
  lesson: Lesson,
  className: string,
  subjectName: string,
  includeAnswers = false,
  levelFilter: 'all' | 'basic' | 'advanced' = 'all'
): Promise<Uint8Array> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logoDataUri = await getCompanyLogoDataUri();
  const yRef = { y: 42 };
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

  const allQuestions = lesson.quizQuestions || [];
  const basicQs = allQuestions.filter((q) => q.level !== 'advanced');
  const advancedQs = allQuestions.filter((q) => q.level === 'advanced');
  const questions =
    levelFilter === 'basic'
      ? basicQs
      : levelFilter === 'advanced'
        ? advancedQs
        : allQuestions;
  const levelSubtitle =
    levelFilter === 'basic'
      ? 'Basic Level (Topics & Sub-Topics)'
      : levelFilter === 'advanced'
        ? 'Advanced Level (Classes 8, 9 & 10)'
        : advancedQs.length > 0
          ? 'Two-Level Quiz: Basic + Advanced (Classes 8–10)'
          : 'Multiple Choice Questions';

  addPdfBanner(
    doc,
    logoDataUri,
    `NATTON SKILLX JUNIOR  |  ${includeAnswers ? 'QUIZ: QUESTIONS + ANSWERS' : 'QUIZ: QUESTIONS ONLY'}`,
    `Day ${lesson.dayNumber}: ${(lesson.title || 'Quick Quiz').slice(0, 44)}`,
    includeAnswers ? [241, 90, 41] : [251, 176, 59]
  );

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  addWrappedText(
    doc,
    `${className} · ${subjectName} · ${levelSubtitle} · Total Questions: ${questions.length}`,
    16,
    yRef,
    178
  );

  if (!includeAnswers) {
    yRef.y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.rect(16, yRef.y, 178, 12);
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Student Name: _________________________   Date: ______________   Score: _____ / ${questions.length}`,
      20,
      yRef.y + 7.5
    );
    yRef.y += 18;
  } else {
    yRef.y += 2;
  }

  const renderList = (list: typeof allQuestions, prefix: string) => {
    list.forEach((q, idx) => {
      if (yRef.y > 250) {
        doc.addPage();
        yRef.y = 20;
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(11, 27, 74);
      doc.setFontSize(10.5);
      addWrappedText(doc, `${prefix}${idx + 1}. ${q.question}`, 16, yRef, 178);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);

      (q.options || []).forEach((opt, oIdx) => {
        const isCorrect = includeAnswers && oIdx === q.correctIndex;
        const letter = letters[oIdx] || String(oIdx + 1);
        if (isCorrect) {
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(21, 128, 61);
          addWrappedText(doc, `   [CORRECT] ${letter}) ${opt}`, 16, yRef, 174);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(30, 41, 59);
        } else {
          doc.setTextColor(51, 65, 85);
          addWrappedText(doc, `   ${includeAnswers ? '  ' : '( ) '} ${letter}) ${opt}`, 16, yRef, 174);
        }
      });

      if (includeAnswers) {
        const ansLetter = letters[q.correctIndex] || String((q.correctIndex ?? 0) + 1);
        const ansText = q.options?.[q.correctIndex] ?? '';
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(21, 128, 61);
        addWrappedText(doc, `   Answer: ${ansLetter}) ${ansText}`, 16, yRef, 174);
        if (q.explanation) {
          doc.setFont('helvetica', 'italic');
          doc.setTextColor(71, 85, 105);
          addWrappedText(doc, `   Explanation: ${q.explanation}`, 16, yRef, 174);
        }
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(30, 41, 59);
      }
      yRef.y += 4;
    });
  };

  if (questions.length === 0) {
    addSectionHeader(doc, levelSubtitle, yRef);
    addWrappedText(doc, 'No quiz questions have been generated for this level yet.', 16, yRef, 178);
  } else if (levelFilter === 'all' && basicQs.length > 0 && advancedQs.length > 0) {
    addSectionHeader(
      doc,
      includeAnswers
        ? 'Part A — Basic Level (Topics & Sub-Topics) · Answer Key'
        : 'Part A — Basic Level (Topics & Sub-Topics)',
      yRef
    );
    renderList(basicQs, 'B');
    addSectionHeader(
      doc,
      includeAnswers
        ? 'Part B — Advanced Level (Classes 8, 9 & 10) · Answer Key'
        : 'Part B — Advanced Level (Classes 8, 9 & 10)',
      yRef
    );
    renderList(advancedQs, 'A');
  } else {
    addSectionHeader(doc, includeAnswers ? `${levelSubtitle} · Answer Key` : levelSubtitle, yRef);
    renderList(questions, levelFilter === 'advanced' ? 'A' : levelFilter === 'basic' ? 'B' : 'Q');
  }

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `NATTON SkillX Junior · Day ${lesson.dayNumber} · ${includeAnswers ? 'Quiz (Questions + Answers)' : 'Quiz (Questions Only)'}`,
      16,
      289
    );
    doc.text(`Page ${i} of ${pageCount}`, 194, 289, { align: 'right' });
  }

  return new Uint8Array(doc.output('arraybuffer'));
}

export async function buildAssignmentPdfBytes(
  lesson: Lesson,
  assignment: Assignment,
  className: string,
  subjectName: string,
  answerKey?: AnswerKey | null,
  includeQuestionsWithAnswers = false,
  bandLabel?: string
): Promise<Uint8Array> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logoDataUri = await getCompanyLogoDataUri();
  const yRef = { y: 43 };

  const levelPrefix = bandLabel ? `${bandLabel.toUpperCase()}  |  ` : '';
  const headerTag = answerKey
    ? includeQuestionsWithAnswers
      ? `${levelPrefix}ASSIGNMENT: QUESTIONS + ANSWERS`
      : `${levelPrefix}TEACHER ANSWER KEY`
    : `${levelPrefix}ASSIGNMENT: QUESTIONS ONLY`;

  addPdfBanner(
    doc,
    logoDataUri,
    `NATTON SKILLX JUNIOR  |  ${headerTag}`,
    `Day ${lesson.dayNumber}: ${(lesson.title || 'Assignment').slice(0, 44)}`,
    answerKey ? [241, 90, 41] : [0, 168, 232]
  );

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(10);
  addWrappedText(
    doc,
    `${className}${bandLabel ? ` · Level: ${bandLabel}` : ''} · ${subjectName} · Difficulty: ${assignment.difficulty || 'Standard'}`,
    16,
    yRef,
    178
  );

  const answerById = new Map<string, { section: string; answer: string; explanation?: string }>();
  if (answerKey?.answers?.length) {
    for (const item of answerKey.answers) {
      answerById.set(String(item.questionId || '').trim().toLowerCase(), item);
    }
  }

  const groups: Array<[string, Array<{ id: string; prompt: string; hint?: string }> | undefined]> = [
    ['A. Remember', assignment.remember],
    ['B. Understand', assignment.understand],
    ['C. Apply', assignment.apply],
    ['D. Think', assignment.think],
  ];

  if (answerKey && !includeQuestionsWithAnswers) {
    addSectionHeader(doc, 'Answer Key', yRef);
    for (const item of answerKey.answers || []) {
      doc.setFont('helvetica', 'bold');
      addWrappedText(doc, `[${item.questionId}] ${item.section}`, 16, yRef, 178);
      doc.setFont('helvetica', 'normal');
      addWrappedText(doc, `Answer: ${item.answer}`, 16, yRef, 178);
      if (item.explanation) {
        addWrappedText(doc, `Note: ${item.explanation}`, 16, yRef, 178);
      }
      yRef.y += 2;
    }
    if (answerKey.gradingNotes) {
      addSectionHeader(doc, 'Grading Guidance', yRef);
      addWrappedText(doc, answerKey.gradingNotes, 16, yRef, 178);
    }
  } else {
    if (!answerKey) {
      yRef.y += 2;
      doc.setDrawColor(203, 213, 225);
      doc.rect(16, yRef.y, 178, 11);
      doc.setFontSize(9.5);
      doc.setTextColor(51, 65, 85);
      doc.text(
        'Student Name: ___________________________   Class: __________   Date: ____________',
        20,
        yRef.y + 7
      );
      yRef.y += 16;
    }

    const matchedIds = new Set<string>();
    for (const [label, qs] of groups) {
      if (!qs?.length) continue;
      addSectionHeader(doc, label, yRef);
      for (const q of qs) {
        if (yRef.y > 258) {
          doc.addPage();
          yRef.y = 20;
        }
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(11, 27, 74);
        addWrappedText(doc, `${q.id}. ${q.prompt}`, 16, yRef, 178);
        doc.setFont('helvetica', 'normal');
        if (q.hint && !answerKey) {
          doc.setTextColor(100, 116, 139);
          addWrappedText(doc, `   Hint: ${q.hint}`, 16, yRef, 174);
          doc.setTextColor(30, 41, 59);
        }
        if (answerKey && includeQuestionsWithAnswers) {
          const key = String(q.id || '').trim().toLowerCase();
          const ans = answerById.get(key);
          if (ans) {
            matchedIds.add(key);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(21, 128, 61);
            addWrappedText(doc, `   Answer: ${ans.answer}`, 16, yRef, 174);
            if (ans.explanation) {
              doc.setFont('helvetica', 'italic');
              doc.setTextColor(71, 85, 105);
              addWrappedText(doc, `   Note: ${ans.explanation}`, 16, yRef, 174);
            }
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(30, 41, 59);
          }
          yRef.y += 4;
        } else {
          yRef.y += 8;
        }
      }
    }

    if (answerKey && includeQuestionsWithAnswers) {
      const extras = (answerKey.answers || []).filter(
        (item) => !matchedIds.has(String(item.questionId || '').trim().toLowerCase())
      );
      if (extras.length > 0) {
        addSectionHeader(doc, 'Additional Answer Key Notes', yRef);
        for (const item of extras) {
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(11, 27, 74);
          addWrappedText(doc, `[${item.questionId}] ${item.section}`, 16, yRef, 178);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(21, 128, 61);
          addWrappedText(doc, `   Answer: ${item.answer}`, 16, yRef, 174);
          if (item.explanation) {
            doc.setFont('helvetica', 'italic');
            doc.setTextColor(71, 85, 105);
            addWrappedText(doc, `   Note: ${item.explanation}`, 16, yRef, 174);
          }
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(30, 41, 59);
          yRef.y += 3;
        }
      }
    }

    if (assignment.creativeActivity) {
      addSectionHeader(doc, 'E. Creative Activity', yRef);
      doc.setFont('helvetica', 'bold');
      addWrappedText(doc, assignment.creativeActivity.title, 16, yRef, 178);
      doc.setFont('helvetica', 'normal');
      addWrappedText(doc, assignment.creativeActivity.instructions, 16, yRef, 178);
      addWrappedText(doc, `Deliverable: ${assignment.creativeActivity.deliverable}`, 16, yRef, 178);
    }

    if (answerKey && includeQuestionsWithAnswers && answerKey.gradingNotes) {
      addSectionHeader(doc, 'Grading Guidance', yRef);
      addWrappedText(doc, answerKey.gradingNotes, 16, yRef, 178);
    }
  }

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`NATTON SkillX Junior · Day ${lesson.dayNumber} · ${headerTag}`, 16, 289);
    doc.text(`Page ${i} of ${pageCount}`, 194, 289, { align: 'right' });
  }

  return new Uint8Array(doc.output('arraybuffer'));
}

export async function buildWeeklyWorksheetPdfBytes(
  worksheet: WeeklyWorksheet,
  className: string,
  subjectName: string
): Promise<Uint8Array> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logoDataUri = await getCompanyLogoDataUri();
  const yRef = { y: 41 };

  addPdfBanner(
    doc,
    logoDataUri,
    `NATTON SKILLX JUNIOR  ·  ${worksheet.weekLabel.toUpperCase()}`,
    worksheet.title || 'Sunday Weekly Assignment',
    [0, 168, 232],
    `${className}  |  ${subjectName}  |  Total Marks: ${worksheet.totalMarks || 30}  |  Questions Only`
  );

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(16, yRef.y, 178, 16, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 27, 74);
  doc.text('Student Name: _________________________________', 20, yRef.y + 6.5);
  doc.text('Date: ______________', 135, yRef.y + 6.5);
  doc.text('Class / Sec: _______________', 20, yRef.y + 12.5);
  doc.text('Roll No: __________', 90, yRef.y + 12.5);
  doc.text(`Score: _____ / ${String(worksheet.totalMarks || 30)}`, 145, yRef.y + 12.5);
  yRef.y += 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  if (worksheet.instructions) {
    addWrappedText(doc, `Instructions: ${worksheet.instructions}`, 16, yRef, 178, 5);
  }
  if (worksheet.topicsCovered?.length) {
    addWrappedText(doc, `Topics Covered: ${worksheet.topicsCovered.join(' · ')}`, 16, yRef, 178, 5);
  }
  yRef.y += 2;

  if (worksheet.mcqs?.length) {
    addSectionHeader(doc, 'Section A — Multiple Choice Questions (Tick the Correct Option)', yRef);
    worksheet.mcqs.forEach((q, idx) => {
      if (yRef.y > 255) {
        doc.addPage();
        yRef.y = 20;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      addWrappedText(doc, `${idx + 1}. ${q.question}`, 16, yRef, 178, 5.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(51, 65, 85);
      const labels = ['A', 'B', 'C', 'D'];
      (q.options || []).slice(0, 4).forEach((opt, oi) => {
        addWrappedText(doc, `   ( ${labels[oi] || oi + 1} )  ${opt}`, 18, yRef, 172, 5);
      });
      yRef.y += 2.5;
    });
  }

  if (worksheet.fillInTheBlanks?.length) {
    addSectionHeader(doc, 'Section B — Fill in the Blanks', yRef);
    if (worksheet.wordBank?.length) {
      doc.setFillColor(240, 249, 255);
      doc.setDrawColor(186, 230, 253);
      doc.roundedRect(16, yRef.y, 178, 10, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(3, 105, 161);
      doc.text(`Word Bank:  ${worksheet.wordBank.join('   |   ')}`, 19, yRef.y + 6.3, { maxWidth: 172 });
      yRef.y += 14;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(30, 41, 59);
    }
    worksheet.fillInTheBlanks.forEach((item, idx) => {
      addWrappedText(doc, `${idx + 1}. ${item.prompt}`, 16, yRef, 178, 6.2);
      yRef.y += 1.5;
    });
  }

  if (worksheet.trueFalse?.length) {
    addSectionHeader(doc, 'Section C — Write True or False', yRef);
    worksheet.trueFalse.forEach((item, idx) => {
      addWrappedText(doc, `${idx + 1}. ${item.statement}   [ _____________ ]`, 16, yRef, 178, 6.2);
      yRef.y += 1.2;
    });
  }

  if (worksheet.matchFollowing?.length) {
    addSectionHeader(doc, 'Section D — Match the Following', yRef);
    if (yRef.y > 240) {
      doc.addPage();
      yRef.y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(11, 27, 74);
    doc.text('Column A', 18, yRef.y);
    doc.text('Column B', 106, yRef.y);
    yRef.y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    const colLetters = ['a', 'b', 'c', 'd', 'e', 'f'];
    worksheet.matchFollowing.forEach((pair, idx) => {
      if (yRef.y > 270) {
        doc.addPage();
        yRef.y = 20;
      }
      const leftLines = doc.splitTextToSize(`${idx + 1}. ${pair.columnA}`, 80) as string[];
      const rightLines = doc.splitTextToSize(`${colLetters[idx] || idx + 1}) ${pair.columnB}`, 82) as string[];
      const maxLines = Math.max(leftLines.length, rightLines.length);
      for (let li = 0; li < maxLines; li++) {
        if (leftLines[li]) doc.text(leftLines[li], 18, yRef.y);
        if (rightLines[li]) doc.text(rightLines[li], 106, yRef.y);
        yRef.y += 5.5;
      }
      yRef.y += 1.5;
    });
  }

  if (worksheet.shortQuestions?.length) {
    addSectionHeader(doc, 'Section E — Short Answer Questions', yRef);
    worksheet.shortQuestions.forEach((q, idx) => {
      if (yRef.y > 250) {
        doc.addPage();
        yRef.y = 20;
      }
      addWrappedText(doc, `${idx + 1}. ${q.prompt}`, 16, yRef, 178, 5.8);
      yRef.y += 2;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.line(18, yRef.y + 4, 192, yRef.y + 4);
      doc.line(18, yRef.y + 11, 192, yRef.y + 11);
      yRef.y += 15;
    });
  }

  if (worksheet.applicationQuestions?.length) {
    addSectionHeader(doc, 'Section F — Application & Real-Life Example Questions', yRef);
    worksheet.applicationQuestions.forEach((q, idx) => {
      if (yRef.y > 246) {
        doc.addPage();
        yRef.y = 20;
      }
      addWrappedText(doc, `${idx + 1}. ${q.prompt}`, 16, yRef, 178, 5.8);
      yRef.y += 2;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.line(18, yRef.y + 4, 192, yRef.y + 4);
      doc.line(18, yRef.y + 11, 192, yRef.y + 11);
      doc.line(18, yRef.y + 18, 192, yRef.y + 18);
      yRef.y += 22;
    });
  }

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `NATTON SkillX Junior · ${className} · ${subjectName} · Sunday Weekly Worksheet (Questions Only)`,
      16,
      289
    );
    doc.text(`Page ${i} of ${pageCount}`, 194, 289, { align: 'right' });
  }

  return new Uint8Array(doc.output('arraybuffer'));
}

function cleanPptText(val: unknown): string {
  if (val === null || val === undefined) return '';
  let raw = '';
  if (typeof val === 'string') {
    raw = val;
  } else if (Array.isArray(val)) {
    raw = val.map((item) => cleanPptText(item)).filter(Boolean).join('; ');
  } else if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (obj.title && obj.description) {
      raw = `${String(obj.title)}: ${String(obj.description)}`;
    } else if (obj.text) {
      raw = String(obj.text);
    } else if (obj.term && obj.definition) {
      raw = `${String(obj.term)}: ${String(obj.definition)}`;
    } else {
      raw = Object.values(obj).filter((v) => typeof v === 'string').join(' — ');
    }
  } else {
    raw = String(val);
  }
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function estimateWrappedLines(text: string, fontSizePt: number, boxWidthIn: number, isBold = false): number {
  const charWidthIn = ((isBold ? 0.59 : 0.54) * fontSizePt) / 72;
  const charsPerLine = Math.max(8, Math.floor(boxWidthIn / Math.max(0.03, charWidthIn)));
  let total = 0;
  for (const para of text.split('\n')) {
    const trimmed = para.trim();
    if (!trimmed) {
      total += 0.6;
      continue;
    }
    const words = trimmed.split(/\s+/);
    let lineLen = 0;
    let lines = 1;
    for (const word of words) {
      if (lineLen === 0) {
        if (word.length > charsPerLine) {
          lines += Math.floor((word.length - 1) / charsPerLine);
          lineLen = ((word.length - 1) % charsPerLine) + 1;
        } else {
          lineLen = word.length;
        }
      } else if (lineLen + 1 + word.length <= charsPerLine) {
        lineLen += 1 + word.length;
      } else {
        lines += 1;
        if (word.length > charsPerLine) {
          lines += Math.floor((word.length - 1) / charsPerLine);
          lineLen = ((word.length - 1) % charsPerLine) + 1;
        } else {
          lineLen = word.length;
        }
      }
    }
    total += lines;
  }
  return Math.max(1, total);
}

function fitFontSizeForBox(
  paragraphs: string[],
  boxWidthIn: number,
  boxHeightIn: number,
  opts: {
    maxPt: number;
    minPt: number;
    lineHeight?: number;
    paraSpaceAfterPt?: number;
    isBold?: boolean;
    hasBullets?: boolean;
  }
): number {
  const clean = paragraphs.map((p) => cleanPptText(p)).filter(Boolean);
  if (!clean.length) return opts.maxPt;
  const lineHeight = opts.lineHeight ?? 1.28;
  const spaceAfterIn = (opts.paraSpaceAfterPt ?? 4) / 72;
  const effectiveW = Math.max(0.5, boxWidthIn - (opts.hasBullets ? 0.34 : 0.08));
  const safeH = Math.max(0.2, boxHeightIn * 0.94);

  for (let pt = opts.maxPt; pt >= opts.minPt; pt = Math.round((pt - 0.5) * 10) / 10) {
    let totalH = 0;
    for (let i = 0; i < clean.length; i++) {
      const lines = estimateWrappedLines(clean[i], pt, effectiveW, Boolean(opts.isBold));
      totalH += (lines * pt * lineHeight) / 72;
      if (i < clean.length - 1) totalH += spaceAfterIn;
    }
    if (totalH <= safeH) return pt;
  }
  return opts.minPt;
}

async function hashBytesHex(bytes: Uint8Array): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const digest = await crypto.subtle.digest('SHA-256', ab);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

async function deduplicatePptxMedia(bytes: Uint8Array): Promise<Uint8Array> {
  try {
    const zip = await JSZip.loadAsync(bytes);
    const mediaPaths = Object.keys(zip.files)
      .filter((name) => name.startsWith('ppt/media/') && !zip.files[name].dir)
      .sort();

    if (mediaPaths.length <= 1) return bytes;

    const hashToCanonicalFile = new Map<string, string>();
    const renameMap = new Map<string, string>();

    for (const fullPath of mediaPaths) {
      const fileEntry = zip.file(fullPath);
      if (!fileEntry) continue;
      const data = await fileEntry.async('uint8array');
      const hash = await hashBytesHex(data);
      if (!hash) return bytes;
      const fileName = fullPath.slice('ppt/media/'.length);
      const existing = hashToCanonicalFile.get(hash);
      if (existing) {
        renameMap.set(fileName, existing);
        zip.remove(fullPath);
      } else {
        hashToCanonicalFile.set(hash, fileName);
      }
    }

    if (renameMap.size === 0) return bytes;

    const relPaths = Object.keys(zip.files).filter(
      (name) => name.startsWith('ppt/') && name.endsWith('.rels') && !zip.files[name].dir
    );
    for (const relPath of relPaths) {
      const relFile = zip.file(relPath);
      if (!relFile) continue;
      const xml = await relFile.async('string');
      let updated = xml;
      for (const [dupName, canonicalName] of renameMap.entries()) {
        const escaped = dupName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        updated = updated.replace(
          new RegExp(`(Target="(?:\\.\\.\\/|\\/ppt\\/)?media\\/)${escaped}(")`, 'g'),
          `$1${canonicalName}$2`
        );
      }
      if (updated !== xml) {
        zip.file(relPath, updated);
      }
    }

    return await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
  } catch {
    return bytes;
  }
}

export async function buildPptxBytes(
  lesson: Lesson,
  ppt: PptContent,
  className: string,
  subjectName: string
): Promise<Uint8Array> {
  const pres = new PptxGenJS();
  const FONT = 'Arial';
  pres.layout = 'LAYOUT_16x9';
  pres.author = 'NATTON SkillX Junior';
  pres.title = cleanPptText(`${lesson.chapterName ? `${lesson.chapterName} — ` : ''}${lesson.title}`);
  pres.theme = { headFontFace: FONT, bodyFontFace: FONT };

  const logoDataUri = normalizePptImageDataUri(await getCompanyLogoDataUri());
  const accentPalette = ['0284C7', 'F15A29', '65A30D', 'D97706'];
  const totalSlides = ppt.slides.length;
  const safeClass = cleanPptText(className || 'Class 4');
  const safeSubject = cleanPptText(subjectName || 'Artificial Intelligence');
  const safeChapter = cleanPptText(lesson.chapterName || '');

  const layoutMeta: Record<string, { label: string; color: string; bg: string; boxBg: string; boxLine: string }> = {
    definition: { label: 'DETAILED DEFINITION', color: '0284C7', bg: 'F0F9FF', boxBg: 'E0F2FE', boxLine: '7DD3FC' },
    example: { label: 'REAL-WORLD EXAMPLE', color: '0D9488', bg: 'F0FDFA', boxBg: 'CCFBF1', boxLine: '5EEAD4' },
    question: { label: 'ASK THE CLASS · ANSWERS AT END', color: 'D97706', bg: 'FFFBEB', boxBg: 'FEF3C7', boxLine: 'FCD34D' },
    answer_key: { label: 'ANSWER KEY · REVEAL', color: '059669', bg: 'ECFDF5', boxBg: 'D1FAE5', boxLine: '6EE7B7' },
    story: { label: 'STORY BEHIND IT', color: '7C3AED', bg: 'F5F3FF', boxBg: 'EDE9FE', boxLine: 'C4B5FD' },
    recap: { label: 'CHAPTER RECAP', color: '0B1B4A', bg: 'F8FAFC', boxBg: 'E2E8F0', boxLine: 'CBD5E1' },
    activity: { label: 'HANDS-ON ACTIVITY', color: 'EA580C', bg: 'FFF7ED', boxBg: 'FFEDD5', boxLine: 'FDBA74' },
  };

  for (let slideIdx = 0; slideIdx < ppt.slides.length; slideIdx++) {
    const slideData = ppt.slides[slideIdx];
    const slide = pres.addSlide();
    const rawNum = Number(slideData.slideNumber);
    const slideNum = Number.isFinite(rawNum) && rawNum > 0 ? Math.round(rawNum) : slideIdx + 1;
    const layoutKey = String(slideData.layoutType || '').toLowerCase();
    const cleanTitle = cleanPptText(slideData.title || `Day ${lesson.dayNumber}: ${lesson.title}`);
    const cleanBullets = (Array.isArray(slideData.bullets) ? slideData.bullets : [])
      .map((b) => cleanPptText(b))
      .filter(Boolean);
    const cleanVisualCue = cleanPptText(slideData.visualCue || '');
    const cleanTakeaway = cleanPptText(slideData.takeaway || '');
    const cleanNotes = cleanPptText(slideData.speakerNotes || '');

    const isCover = slideNum === 1 || slideIdx === 0 || layoutKey === 'cover';
    const isQuestion =
      layoutKey === 'question' || /ask the class|check question|challenge question/i.test(cleanTitle);
    const isAnswerKey = layoutKey === 'answer_key' || /answer key/i.test(cleanTitle);
    const meta = layoutMeta[isAnswerKey ? 'answer_key' : isQuestion ? 'question' : layoutKey] || null;
    const accent = meta?.color || accentPalette[(slideNum - 1) % accentPalette.length];

    const slideVisualKey = resolveSlideVisualKey({
      ...slideData,
      slideNumber: slideNum,
      title: cleanTitle,
      bullets: cleanBullets,
      visualCue: cleanVisualCue,
    });
    const customDataUri = normalizePptImageDataUri(slideData.imageUrl);
    const slideImageUri = customDataUri || normalizePptImageDataUri(await getSlideImageDataUri(slideVisualKey));

    if (isCover) {
      slide.background = { color: '0B1B4A' };
      slide.addShape(pres.ShapeType.rect, { x: 0, y: 5.26, w: 10, h: 0.365, fill: { color: '00A8E8' } });

      if (logoDataUri) {
        slide.addShape(pres.ShapeType.roundRect, {
          x: 7.05, y: 0.24, w: 2.35, h: 1.08,
          fill: { color: 'FFFFFF' },
          line: { color: '38BDF8', width: 1 },
          rectRadius: 0.12,
        });
        slide.addImage({
          data: logoDataUri,
          x: 7.18, y: 0.31, w: 2.09, h: 0.94,
          sizing: { type: 'contain', w: 2.09, h: 0.94 },
        });
      }

      const coverTextW = slideImageUri ? 5.22 : 8.6;
      const coverHeader = `NATTON SKILLX JUNIOR  ·  ${safeClass.toUpperCase()}  ·  ${safeSubject.toUpperCase()}`;
      const coverHeaderW = logoDataUri ? 6.25 : 8.6;
      slide.addText(coverHeader, {
        x: 0.65, y: 0.56, w: coverHeaderW, h: 0.44,
        fontFace: FONT,
        fontSize: fitFontSizeForBox([coverHeader], coverHeaderW, 0.44, { maxPt: 10.5, minPt: 7.5, isBold: true }),
        color: '7DD3FC', bold: true, wrap: true, fit: 'shrink', valign: 'middle', margin: [0, 0, 0, 0],
      });

      slide.addText(cleanTitle, {
        x: 0.65, y: 1.14, w: coverTextW, h: 1.38,
        fontFace: FONT,
        fontSize: fitFontSizeForBox([cleanTitle], coverTextW, 1.38, {
          maxPt: slideImageUri ? 26 : 31, minPt: 15, lineHeight: 1.18, isBold: true,
        }),
        color: 'FFFFFF', bold: true, wrap: true, fit: 'shrink', valign: 'middle', margin: [0, 0, 0, 0],
      });

      let agendaTopY = 2.66;
      if (safeChapter) {
        slide.addText(safeChapter, {
          x: 0.65, y: 2.58, w: coverTextW, h: 0.46,
          fontFace: FONT,
          fontSize: fitFontSizeForBox([safeChapter], coverTextW, 0.46, { maxPt: 13.5, minPt: 9, lineHeight: 1.2 }),
          color: 'CBD5E1', wrap: true, fit: 'shrink', valign: 'top', margin: [0, 0, 0, 0],
        });
        agendaTopY = 3.12;
      }

      if (cleanBullets.length) {
        const agendaH = Math.max(0.9, 4.56 - agendaTopY);
        const agendaSpace = cleanBullets.length > 5 ? 2.5 : 4;
        const agendaFont = fitFontSizeForBox(cleanBullets, coverTextW, agendaH, {
          maxPt: 12, minPt: 8.5, lineHeight: 1.25, paraSpaceAfterPt: agendaSpace, hasBullets: true,
        });
        slide.addText(
          cleanBullets.map((b, idx) => ({
            text: b,
            options: {
              bullet: true,
              breakLine: idx < cleanBullets.length - 1,
              fontFace: FONT, fontSize: agendaFont, color: 'E2E8F0', paraSpaceAfter: agendaSpace,
            },
          })),
          { x: 0.65, y: agendaTopY, w: coverTextW, h: agendaH, valign: 'top', wrap: true, fit: 'shrink', margin: [2, 2, 2, 2] }
        );
      }

      if (slideImageUri) {
        slide.addShape(pres.ShapeType.roundRect, {
          x: 6.08, y: 1.48, w: 3.32, h: 2.52,
          fill: { color: 'FFFFFF' },
          line: { color: '38BDF8', width: 1.5 },
          rectRadius: 0.14,
        });
        slide.addImage({
          data: slideImageUri,
          x: 6.18, y: 1.56, w: 3.12, h: 2.36,
          sizing: { type: 'contain', w: 3.12, h: 2.36 },
        });
        if (cleanVisualCue) {
          slide.addText(cleanVisualCue, {
            x: 6.08, y: 4.06, w: 3.32, h: 0.5,
            fontFace: FONT,
            fontSize: fitFontSizeForBox([cleanVisualCue], 3.32, 0.5, { maxPt: 8.5, minPt: 6.5, lineHeight: 1.18 }),
            color: 'BAE6FD', italic: true, align: 'center', valign: 'top', wrap: true, fit: 'shrink', margin: [1, 2, 1, 2],
          });
        }
      }

      if (cleanTakeaway) {
        slide.addText(cleanTakeaway, {
          x: 0.65, y: 4.66, w: 8.7, h: 0.48,
          fontFace: FONT,
          fontSize: fitFontSizeForBox([cleanTakeaway], 8.7, 0.48, { maxPt: 11.5, minPt: 8, lineHeight: 1.2 }),
          color: 'FBB03B', italic: true, wrap: true, fit: 'shrink', valign: 'middle', margin: [0, 0, 0, 0],
        });
      }

      slide.addText(`NATTON SkillX Junior  ·  Slide ${slideNum} of ${totalSlides}`, {
        x: 0.65, y: 5.31, w: 8.7, h: 0.25,
        fontFace: FONT, fontSize: 9, color: 'FFFFFF', bold: true, fit: 'shrink', margin: [0, 0, 0, 0],
      });
    } else {
      slide.background = { color: meta?.bg || 'F8FAFC' };
      slide.addShape(pres.ShapeType.rect, { x: 0, y: 0, w: 10, h: 0.12, fill: { color: accent } });

      if (logoDataUri) {
        slide.addShape(pres.ShapeType.roundRect, {
          x: 7.56, y: 0.18, w: 1.88, h: 0.92,
          fill: { color: 'FFFFFF' },
          line: { color: meta?.boxLine || 'CBD5E1', width: 0.75 },
          rectRadius: 0.1,
        });
        slide.addImage({
          data: logoDataUri,
          x: 7.66, y: 0.24, w: 1.68, h: 0.8,
          sizing: { type: 'contain', w: 1.68, h: 0.8 },
        });
      }

      const headerW = logoDataUri ? 6.8 : 8.8;
      const kickerText = `${meta ? `${meta.label}  ·  ` : ''}SLIDE ${slideNum} OF ${totalSlides}  ·  ${safeClass.toUpperCase()}`;
      slide.addText(kickerText, {
        x: 0.6, y: 0.2, w: headerW, h: 0.26,
        fontFace: FONT,
        fontSize: fitFontSizeForBox([kickerText], headerW, 0.26, { maxPt: 9.2, minPt: 7, isBold: true }),
        color: meta ? meta.color : '64748B', bold: true, wrap: true, fit: 'shrink', valign: 'middle', margin: [0, 0, 0, 0],
      });

      slide.addText(cleanTitle, {
        x: 0.6, y: 0.48, w: headerW, h: 0.76,
        fontFace: FONT,
        fontSize: fitFontSizeForBox([cleanTitle], headerW, 0.76, { maxPt: 20.5, minPt: 12.5, lineHeight: 1.16, isBold: true }),
        color: '0B1B4A', bold: true, wrap: true, fit: 'shrink', valign: 'middle', margin: [0, 0, 0, 0],
      });

      const hasRightPanel = Boolean(slideImageUri || cleanVisualCue);
      const bulletW = hasRightPanel ? 5.65 : 8.82;
      const bulletInnerW = bulletW - 0.36;
      const bulletInnerH = 3.0;
      const isPlainList = isQuestion || isAnswerKey;
      const maxBulletPt = isPlainList ? 12.5 : cleanBullets.length > 4 ? 12 : 13.5;
      const paraSpace = isPlainList
        ? cleanBullets.length > 3 ? 5 : 8
        : cleanBullets.length > 5 ? 3 : 5.5;
      const bulletFont = fitFontSizeForBox(cleanBullets, bulletInnerW, bulletInnerH, {
        maxPt: maxBulletPt, minPt: 8.5, lineHeight: 1.26, paraSpaceAfterPt: paraSpace, hasBullets: !isPlainList,
      });

      if (cleanBullets.length) {
        slide.addShape(pres.ShapeType.roundRect, {
          x: 0.58, y: 1.34, w: bulletW, h: 3.26,
          fill: { color: 'FFFFFF' },
          line: { color: meta?.boxLine || 'E2E8F0', width: 1 },
          rectRadius: 0.08,
        });
        slide.addText(
          cleanBullets.map((b, idx) => ({
            text: b,
            options: {
              bullet: !isPlainList,
              breakLine: idx < cleanBullets.length - 1,
              fontFace: FONT, fontSize: bulletFont, color: '1E293B', paraSpaceAfter: paraSpace,
            },
          })),
          { x: 0.76, y: 1.46, w: bulletInnerW, h: bulletInnerH, valign: 'top', wrap: true, fit: 'shrink', margin: [2, 2, 2, 2] }
        );
      }

      if (hasRightPanel) {
        slide.addShape(pres.ShapeType.roundRect, {
          x: 6.45, y: 1.34, w: 2.95, h: 3.26,
          fill: { color: meta?.boxBg || 'FFFFFF' },
          line: { color: meta?.boxLine || 'CBD5E1', width: 1 },
          rectRadius: 0.1,
        });
        if (slideImageUri) {
          slide.addImage({
            data: slideImageUri,
            x: 6.57, y: 1.44, w: 2.71, h: 1.98,
            sizing: { type: 'contain', w: 2.71, h: 1.98 },
          });
          const captionText =
            cleanVisualCue ||
            (isQuestion
              ? 'Think carefully and discuss with your class!'
              : isAnswerKey
                ? 'Compare with your answers!'
                : cleanTitle);
          slide.addText(captionText, {
            x: 6.59, y: 3.48, w: 2.67, h: 1.04,
            fontFace: FONT,
            fontSize: fitFontSizeForBox([captionText], 2.67, 1.04, { maxPt: 9.2, minPt: 7, lineHeight: 1.2 }),
            color: '334155', italic: !cleanVisualCue, valign: 'top', wrap: true, fit: 'shrink', margin: [1, 2, 1, 2],
          });
        } else {
          slide.addText(
            isQuestion ? 'CLASS DISCUSSION TIP' : isAnswerKey ? 'TEACHER NOTE' : 'VISUAL IDEA',
            { x: 6.65, y: 1.54, w: 2.55, h: 0.28, fontFace: FONT, fontSize: 9, color: accent, bold: true, margin: [0, 0, 0, 0] }
          );
          slide.addText(cleanVisualCue, {
            x: 6.65, y: 1.88, w: 2.55, h: 2.56,
            fontFace: FONT,
            fontSize: fitFontSizeForBox([cleanVisualCue], 2.55, 2.56, { maxPt: 11, minPt: 7.5, lineHeight: 1.24 }),
            color: '334155', valign: 'top', wrap: true, fit: 'shrink', margin: [1, 2, 1, 2],
          });
        }
      }

      const takeawayText =
        cleanTakeaway ||
        (isQuestion ? 'Think carefully! Answers are revealed on the Answer Key slides at the end.' : '');
      if (takeawayText) {
        const fullTakeaway = `${isQuestion ? 'Reminder' : isAnswerKey ? 'Check' : 'Key Takeaway'}: ${takeawayText}`;
        slide.addShape(pres.ShapeType.rect, {
          x: 0.58, y: 4.71, w: 8.82, h: 0.51, fill: { color: meta?.boxBg || 'E0F2FE' },
        });
        slide.addText(fullTakeaway, {
          x: 0.74, y: 4.75, w: 8.5, h: 0.43,
          fontFace: FONT,
          fontSize: fitFontSizeForBox([fullTakeaway], 8.5, 0.43, { maxPt: 10.5, minPt: 7.5, lineHeight: 1.18, isBold: true }),
          color: '0B1B4A', bold: true, wrap: true, fit: 'shrink', valign: 'middle', margin: [0, 0, 0, 0],
        });
      }

      const footerText = `NATTON SkillX Junior  ·  ${safeSubject}${safeChapter ? `  ·  ${safeChapter}` : ''}`;
      slide.addText(footerText, {
        x: 0.6, y: 5.3, w: 7.55, h: 0.25,
        fontFace: FONT,
        fontSize: fitFontSizeForBox([footerText], 7.55, 0.25, { maxPt: 8.5, minPt: 6.5 }),
        color: '64748B', wrap: false, fit: 'shrink', valign: 'middle', margin: [0, 0, 0, 0],
      });
      slide.addText(`${slideNum} / ${totalSlides}`, {
        x: 8.25, y: 5.3, w: 1.15, h: 0.25,
        fontFace: FONT, fontSize: 8.5, color: '64748B', align: 'right', valign: 'middle', margin: [0, 0, 0, 0],
      });
    }

    if (cleanNotes) {
      slide.addNotes(cleanNotes);
    }
  }

  const out = await pres.write({ outputType: 'arraybuffer' });
  const rawBytes = new Uint8Array(out as ArrayBuffer);
  return deduplicatePptxMedia(rawBytes);
}

function buildVideoScriptText(lesson: Lesson, video: VideoContent, className: string, subjectName: string): string {
  const lines = [
    'NATTON SKILLX JUNIOR — FUTURE VIDEO SCRIPT',
    `Class: ${className} | Subject: ${subjectName}`,
    `Day ${lesson.dayNumber}: ${lesson.title}`,
    `Estimated Duration: ${video.durationMinutes || 5} minutes`,
    `Voiceover Tone: ${video.voiceoverTone || 'Warm, curious, age-appropriate teacher voice'}`,
    '',
    '==========================================================',
    '',
  ];
  for (const s of video.scenes || []) {
    lines.push(`SCENE ${s.sceneNumber} — ${s.stage.toUpperCase()} (${s.durationSec}s)`);
    lines.push(`Visual: ${s.visualDescription}`);
    lines.push(`On-Screen Text: ${s.onScreenText}`);
    lines.push(`Narration: ${s.narration}`);
    lines.push('');
  }
  return lines.join('\n');
}

export async function clientDownloadTheoryPdf(lesson: Lesson, className: string, subjectName: string): Promise<void> {
  const bytes = await buildTheoryPdfBytes(lesson, className, subjectName);
  triggerBlobDownload(
    new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    `Day_${lesson.dayNumber}_${lesson.title}_Theory.pdf`
  );
}

export async function clientDownloadQuizPdf(
  lesson: Lesson,
  className: string,
  subjectName: string,
  includeAnswers = false,
  levelFilter: 'all' | 'basic' | 'advanced' = 'all'
): Promise<void> {
  const bytes = await buildQuizPdfBytes(lesson, className, subjectName, includeAnswers, levelFilter);
  const levelTag = levelFilter === 'basic' ? 'Basic_' : levelFilter === 'advanced' ? 'Advanced_' : '';
  const suffix = includeAnswers ? `${levelTag}Quiz_Questions_and_Answers.pdf` : `${levelTag}Quiz_Questions.pdf`;
  triggerBlobDownload(
    new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    `Day_${lesson.dayNumber}_${lesson.title}_${suffix}`
  );
}

export async function clientDownloadAssignmentPdf(
  lesson: Lesson,
  assignment: Assignment,
  className: string,
  subjectName: string,
  answerKey?: AnswerKey | null,
  includeQuestionsWithAnswers = false,
  bandLabel?: string,
  bandSlug?: string
): Promise<void> {
  const bytes = await buildAssignmentPdfBytes(
    lesson,
    assignment,
    className,
    subjectName,
    answerKey,
    Boolean(includeQuestionsWithAnswers && answerKey),
    bandLabel
  );
  const typeSuffix = answerKey
    ? includeQuestionsWithAnswers
      ? 'Assignment_Questions_and_Answers.pdf'
      : 'Answer_Key.pdf'
    : 'Assignment_Questions.pdf';
  const slugPart = bandSlug ? `${bandSlug}_` : '';
  triggerBlobDownload(
    new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    `Day_${lesson.dayNumber}_${lesson.title}_${slugPart}${typeSuffix}`
  );
}

export async function clientDownloadWeeklyWorksheetPdf(
  worksheet: WeeklyWorksheet,
  className: string,
  subjectName: string
): Promise<void> {
  const bytes = await buildWeeklyWorksheetPdfBytes(worksheet, className, subjectName);
  triggerBlobDownload(
    new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    `${worksheet.weekLabel || 'Sunday_Weekly'}_Worksheet.pdf`
  );
}

export async function clientDownloadPptxDeck(
  lesson: Lesson,
  ppt: PptContent,
  className: string,
  subjectName: string
): Promise<void> {
  const bytes = await buildPptxBytes(lesson, ppt, className, subjectName);
  triggerBlobDownload(
    new Blob([bytes as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    }),
    `Day_${lesson.dayNumber}_${lesson.title}_Slides.pptx`
  );
}

export async function clientDownloadLessonZip(params: {
  lesson: Lesson;
  className: string;
  subjectName: string;
  ppt?: PptContent | null;
  assignment?: Assignment | null;
  answerKey?: AnswerKey | null;
  video?: VideoContent | null;
  includeQuizAnswers?: boolean;
}): Promise<void> {
  const zip = new JSZip();
  const slug = `Day_${params.lesson.dayNumber}_${params.lesson.title.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40)}`;

  zip.file(`${slug}_Theory.pdf`, await buildTheoryPdfBytes(params.lesson, params.className, params.subjectName));

  if (params.lesson.quizQuestions?.length) {
    zip.file(
      `${slug}_Quiz_Questions.pdf`,
      await buildQuizPdfBytes(params.lesson, params.className, params.subjectName, false)
    );
    if (params.includeQuizAnswers) {
      zip.file(
        `${slug}_Quiz_Questions_and_Answers.pdf`,
        await buildQuizPdfBytes(params.lesson, params.className, params.subjectName, true)
      );
    }
  }

  if (params.ppt?.slides?.length) {
    zip.file(
      `${slug}_Slides.pptx`,
      await buildPptxBytes(params.lesson, params.ppt, params.className, params.subjectName)
    );
  }

  if (params.assignment) {
    if (hasTwoLevelAssignment(params.assignment)) {
      for (const band of ['junior', 'senior'] as const) {
        const resolved = resolveAssignmentForBand(params.assignment, params.answerKey, band);
        const label = getAssignmentBandLabel(band);
        zip.file(
          `${slug}_${resolved.bandSlug}_Assignment_Questions.pdf`,
          await buildAssignmentPdfBytes(
            params.lesson,
            resolved.assignment,
            params.className,
            params.subjectName,
            null,
            false,
            label
          )
        );
        if (resolved.answerKey?.answers?.length) {
          zip.file(
            `${slug}_${resolved.bandSlug}_Assignment_Questions_and_Answers.pdf`,
            await buildAssignmentPdfBytes(
              params.lesson,
              resolved.assignment,
              params.className,
              params.subjectName,
              resolved.answerKey,
              true,
              label
            )
          );
        }
      }
    } else {
      zip.file(
        `${slug}_Assignment_Questions.pdf`,
        await buildAssignmentPdfBytes(params.lesson, params.assignment, params.className, params.subjectName, null, false)
      );
      if (params.answerKey?.answers?.length) {
        zip.file(
          `${slug}_Assignment_Questions_and_Answers.pdf`,
          await buildAssignmentPdfBytes(
            params.lesson,
            params.assignment,
            params.className,
            params.subjectName,
            params.answerKey,
            true
          )
        );
      }
    }
  }

  if (params.video?.scenes?.length) {
    zip.file(
      `${slug}_Video_Script.txt`,
      buildVideoScriptText(params.lesson, params.video, params.className, params.subjectName)
    );
  }

  // Include rendered animated cartoon video (.mp4 with voiceover audio) directly inside the Complete ZIP
  try {
    const { exportMascotVideoBlob } = await import('./mascotVideoEngine.ts');
    const { blob: videoBlob, ext } = await exportMascotVideoBlob({
      lesson: params.lesson,
      scenes: params.video?.scenes,
    });
    zip.file(`${slug}_Video.${ext}`, videoBlob);
  } catch (err) {
    console.warn('[ZIP] Could not render MP4 video into ZIP bundle:', err);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(blob, `Day_${params.lesson.dayNumber}_${params.lesson.title}_Bundle.zip`);
}
