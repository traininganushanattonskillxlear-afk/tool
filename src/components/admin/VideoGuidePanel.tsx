import { Download, Film, Mic, Printer, Sparkles, Video } from 'lucide-react';

const GUIDE_MARKDOWN = `# NATTON SkillX Junior — Mascot & Cartoon Video Creation Guide

## 1. Tools Used Inside This App
| Step | Tool / Technology | What It Does |
| --- | --- | --- |
| Script & Quiz Writing | Gemini AI (Interactions API) | Writes the 30-second 6-scene classroom dialogue, a mid-video Fill-in-the-Blanks question, and a fresh Bonus Video Quiz different from the lesson's main quiz. |
| Mascot & Background Art | Attached PNG Assets (Chiku, Anaya, Sunlit Classroom) | Uses Chiku (robot teacher), Anaya (Indian schoolgirl student), and the sunlit classroom scene directly from /assets/aistudio/. |
| Cutout Processing | HTML5 Canvas Edge Flood-Fill | Automatically removes outer white backgrounds from Chiku and Anaya while keeping internal whites (robot belly, socks, eyes) crisp and solid. |
| Cartoon Animation Engine | HTML5 Canvas 2D + requestAnimationFrame | Renders smooth 1280x720 (16:9) 24fps animation with camera zoom/pan, sliding character entrances, breathing/bounce motion, glowing speaking rings, speech bubbles, animated countdown bars, and celebration confetti. |
| Dual Voice-Over | Browser Web Speech API + Web Audio API | Gives Chiku (Teacher) a calm male voice with a gentle robot chirp, and Anaya (Student) a bright female voice when answering questions. |
| MP4 Video Encoding | WebCodecs VideoEncoder + mp4-muxer | Encodes the animated 30-second cartoon video directly into a downloadable H.264 .mp4 file (with automatic MediaRecorder fallback for older browsers). |
| Complete Bundle Export | JSZip | Packages the Theory PDF, Quiz PDF, PPTX Deck, Assignment PDF, Video Script (.txt), AND the rendered 30s .mp4 video into one downloadable ZIP file. |

## 2. Step-by-Step Guide: Generating a Mascot Lesson Video
1. Upload or select your syllabus in **Admin Panel -> Syllabus Upload** so every day-wise topic is organized clearly.
2. Open **Admin Panel -> Day-Wise Content** and choose a Day lesson.
3. Click **Generate Lesson** (if theory notes, assignment, or quizzes are not ready yet).
4. Open the lesson's **30s Video** tab (Section 05) and click **Generate 30s Script**.
   - Scene 1 (0-5s): Chiku (Teacher, Male Voice) introduces the topic.
   - Scene 2 (5-10s): Anaya (Student, Female Voice) responds with excitement/curiosity.
   - Scene 3 (10-15s): Chiku (Teacher, Male Voice) explains the main concept.
   - Scene 4 (15-20s): Mid-video **Fill in the Blanks** question (Chiku reads blank -> countdown -> Anaya reveals answer).
   - Scene 5 (20-25s): Mid-video **Bonus Video Quiz** (different MCQ from main quiz -> countdown -> Anaya reveals correct option).
   - Scene 6 (25-30s): Recap & celebration pointing students to the assignment and main quizzes.
5. Check the voice selectors below the video player:
   - Set **Chiku (Teacher · Male Voice)** to an English (India) male voice such as Ravi, Rishi, Prabhat, or Madhur and click **Test**.
   - Set **Anaya (Student · Female Voice)** to an English (India) female voice such as Neerja, Heera, Veena, or Swara and click **Test**.
6. Click **Play** (or click directly on the video canvas) to watch the animated cartoon video. Click the **Full Screen** icon in the video bar to project it on a smartboard or classroom screen.
7. Click **Download MP4** to save the 30-second H.264 video directly to your device.
8. Click **Download Complete ZIP** from the lesson top bar (or Student Downloads page) to download all lesson materials including the **30s .mp4 video** and video script text file.

## 3. Optional External Cartoon & Voiceover Tools (For Studio Post-Production)
- **Audacity (Free)**: Record real teacher (male) and student (female) Indian voices cleanly and export MP3/WAV.
- **CapCut / Canva Video (Free Tier)**: Import the downloaded 30s .mp4, drop in the recorded voice tracks, background music, and extra stickers.
- **FFmpeg (Free Command Line)**: Merge an external audio file into the downloaded MP4 with:
  ffmpeg -i Day_1_30s_Video.mp4 -i voiceover.mp3 -c:v copy -c:a aac -shortest Day_1_With_Voice.mp4
- **Character Lip-Sync / 2D Animation Upgrades**: Adobe Express Animate Characters, Live2D, or Rive (using the same Chiku and Anaya turnaround sheets stored in the project).
`;

const TOOLS_TABLE = [
  {
    step: 'Script, Blanks & Quiz',
    tool: 'Gemini AI (Interactions API)',
    detail:
      'Writes the 6-scene 30-second dialogue, a topic-based Fill-in-the-Blanks question, and a brand-new Bonus Video Quiz different from the lesson’s main quiz.',
  },
  {
    step: 'Mascots & Classroom',
    tool: 'Chiku, Anaya & Classroom PNG Assets',
    detail:
      'Uses only two mascots — Chiku (Robot Teacher) and Anaya (Indian Schoolgirl Student) — over the sunlit classroom scene.',
  },
  {
    step: 'Clean Cutouts',
    tool: 'Canvas Edge Flood-Fill Processor',
    detail:
      'Removes outer white backgrounds automatically while keeping internal whites (robot belly, eyes, socks) solid and crisp.',
  },
  {
    step: 'Cartoon Animation',
    tool: 'HTML5 Canvas 2D Engine (24fps, 1280×720)',
    detail:
      'Animates camera zoom/pan, character bounce, speaking aura rings, popping speech bubbles, countdown timers, green answer reveals, and celebration confetti.',
  },
  {
    step: 'Dual Voice-Over',
    tool: 'Web Speech API + Web Audio API',
    detail:
      'Assigns a Male Teacher voice (+ soft chirp) to Chiku while explaining/asking, and a Female Student voice to Anaya while answering.',
  },
  {
    step: 'MP4 Video Export',
    tool: 'WebCodecs VideoEncoder + mp4-muxer',
    detail:
      'Encodes the live animation into a real H.264 .mp4 file in-browser, with automatic MediaRecorder fallback for older browsers.',
  },
  {
    step: 'Complete ZIP Bundle',
    tool: 'JSZip',
    detail:
      'Bundles Theory PDF, Quiz PDF, PPTX Deck, Assignment PDF, Video Script (.txt), AND the rendered 30s .mp4 video inside one ZIP download.',
  },
];

const STEPS = [
  {
    title: 'Step 1 — Upload or Select Your Syllabus',
    text: 'Go to Admin Panel → Syllabus Upload. Enter your Syllabus Heading/Title and save. Previous syllabi remain intact and arranged day-wise.',
  },
  {
    title: 'Step 2 — Generate Day-Wise Notes & Quizzes',
    text: 'Open Day-Wise Content, pick a lesson, and generate the Theory Notes, Hour 1 / Hour 2 Plan, Assignment, and Basic + Advanced Quizzes.',
  },
  {
    title: 'Step 3 — Generate the 30-Second Mascot Video Script',
    text: 'Open the lesson’s 30s Video tab (Section 05) and click “Generate 30s Script”. The AI automatically checks your lesson’s main quiz questions so the video’s Bonus Quiz uses a different question.',
  },
  {
    title: 'Step 4 — Understand the 6-Scene Cartoon Flow',
    text: '0–5s Intro (Male Teacher) → 5–10s Student Reply (Female Student) → 10–15s Concept Explanation (Male Teacher) → 15–20s Fill in the Blanks with countdown & reveal → 20–25s Fresh Bonus Quiz with countdown & green reveal → 25–30s Recap & Celebration.',
  },
  {
    title: 'Step 5 — Configure Male Teacher & Female Student Voices',
    text: 'Below the video player, select an Indian English male voice (Ravi / Rishi / Prabhat / Madhur) for Chiku and an Indian English female voice (Neerja / Heera / Veena / Swara) for Anaya. Click Test on each to verify.',
  },
  {
    title: 'Step 6 — Play & Project in Full Screen',
    text: 'Click directly on the cartoon canvas to play/pause, drag the scrubber bar to jump to any scene (including the Fill-in-the-Blank and Bonus Quiz markers), and click the Full Screen button for smartboard teaching.',
  },
  {
    title: 'Step 7 — Download the 30s MP4 or Full ZIP',
    text: 'Click “Download MP4” for the standalone H.264 video, or click “Download Complete ZIP” to receive Theory PDF, Quiz PDF, PPTX Slides, Assignment PDF, Video Script, and the 30s .mp4 video together in one folder.',
  },
  {
    title: 'Step 8 — Optional Studio Audio Baking (External Tools)',
    text: 'Because browser SpeechSynthesis plays live without embedding into H.264 streams, if you want permanently baked-in studio voiceover inside the MP4 file for WhatsApp/YouTube upload, record or export audio in Audacity and merge it with the MP4 in CapCut, Canva Video, or FFmpeg.',
  },
];

export function VideoGuidePanel() {
  const handleDownloadMarkdown = () => {
    const blob = new Blob([GUIDE_MARKDOWN], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'NATTON_SkillX_Mascot_Video_Creation_Guide.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-5 bg-[#0B1B4A] text-white flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-300/30 flex items-center justify-center">
              <Film className="w-5 h-5 text-sky-300" />
            </div>
            <div>
              <h1 className="font-display text-lg sm:text-xl font-bold">
                Mascot &amp; Cartoon Video Creation Guide
              </h1>
              <p className="text-xs text-sky-200/90 mt-0.5">
                Complete list of tools and step-by-step production workflow for 30-second classroom videos
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#00A8E8] text-[#06102E] rounded-lg hover:bg-sky-300 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Guide (.md)
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/15 border border-white/25 text-white rounded-lg hover:bg-white/25 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
          </div>
        </div>

        {/* Visual Summary Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-6 bg-[#F8FAFC] border-b border-slate-200">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3">
            <Video className="w-5 h-5 text-[#0284C7] shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-bold text-[#0B1B4A]">30s Animated Cartoon Canvas</div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                1280×720 HD playback at 24fps with Chiku &amp; Anaya, smooth motion, fullscreen playback, and H.264 MP4 export.
              </p>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3">
            <Mic className="w-5 h-5 text-[#7C3AED] shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-bold text-[#0B1B4A]">Male Teacher &amp; Female Student Voices</div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Chiku speaks concepts &amp; questions in a calm male voice; Anaya replies &amp; reveals answers in a female student voice.
              </p>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-[#F15A29] shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-bold text-[#0B1B4A]">Blanks + Fresh Bonus Quiz</div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Includes a mid-video Fill-in-the-Blanks challenge and a Bonus MCQ guaranteed to differ from the main lesson quiz.
              </p>
            </div>
          </div>
        </div>

        {/* Tools Used Table */}
        <div className="p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#0B1B4A]">
            1. Tools &amp; Technologies Used in This App
          </h2>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Production Stage</th>
                  <th className="px-4 py-2.5 font-semibold">Tool / Library</th>
                  <th className="px-4 py-2.5 font-semibold">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {TOOLS_TABLE.map((row) => (
                  <tr key={row.step} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-[#0B1B4A] whitespace-nowrap">{row.step}</td>
                    <td className="px-4 py-3 font-medium text-[#0284C7]">{row.tool}</td>
                    <td className="px-4 py-3 text-slate-600">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Step-by-Step Workflow */}
        <div className="px-6 pb-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#0B1B4A]">
            2. Step-by-Step Guide to Create &amp; Download Videos
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {STEPS.map((s) => (
              <div key={s.title} className="bg-slate-50/80 border border-slate-200 rounded-xl p-4">
                <div className="text-xs sm:text-sm font-bold text-[#0B1B4A]">{s.title}</div>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{s.text}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Optional External Tools */}
        <div className="px-6 pb-6">
          <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-4 sm:p-5 space-y-2.5">
            <h3 className="font-display text-sm font-bold text-[#0B1B4A]">
              3. Optional External Cartoon &amp; Audio Tools (If Editing Offline for YouTube)
            </h3>
            <ul className="text-xs text-slate-700 space-y-1.5 list-disc pl-5 leading-relaxed">
              <li>
                <strong>Audacity (Free)</strong> — Record crisp male teacher &amp; female student voiceovers offline and export as MP3/WAV.
              </li>
              <li>
                <strong>CapCut / Canva Video</strong> — Import the downloaded 30s MP4, add background music, sound effects, or custom voice tracks.
              </li>
              <li>
                <strong>FFmpeg (Free CLI)</strong> — Combine the exported MP4 with a studio voiceover file using:{' '}
                <code className="bg-white border border-sky-200 px-1.5 py-0.5 rounded text-[11px] font-mono text-[#0B1B4A]">
                  ffmpeg -i Day_1_30s_Video.mp4 -i voiceover.mp3 -c:v copy -c:a aac -shortest Day_1_Final.mp4
                </code>
              </li>
              <li>
                <strong>Adobe Express Animate / Rive / Live2D</strong> — Optional tools if you want full frame-by-frame lip-sync animation using the same Chiku and Anaya mascot sheets saved in the project.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
