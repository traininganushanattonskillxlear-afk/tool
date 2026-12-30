import {
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildAnimatedStoryboard,
  exportMascotVideoBlob,
  formatVideoTime,
  getStoryboardDurationSec,
  loadMascotVideoAssets,
  pickFemaleStudentVoice,
  pickMaleTeacherVoice,
  playSoftTeacherChirp,
  renderMascotVideoFrame,
  TEACHER_STUDENT_META,
  type ActiveMascot,
  type AnimatedBeat,
  type LoadedVideoAssets,
} from '../lib/mascotVideoEngine.ts';
import type { Lesson, VideoScene } from '../types/curriculum.ts';

export interface MascotVideoPlayerProps {
  lesson: Lesson;
  syllabusTitle?: string;
  scenes?: VideoScene[];
  voiceoverTone?: string;
  onGenerateScript?: () => void;
  generating?: boolean;
  canGenerate?: boolean;
}

export function MascotVideoPlayer({
  lesson,
  syllabusTitle,
  scenes,
  voiceoverTone,
  onGenerateScript,
  generating = false,
  canGenerate = false,
}: MascotVideoPlayerProps) {
  const beats = useMemo(() => buildAnimatedStoryboard(lesson, scenes), [lesson, scenes]);
  const totalDurationSec = useMemo(() => getStoryboardDurationSec(beats), [beats]);
  const [assets, setAssets] = useState<LoadedVideoAssets | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [beatIdx, setBeatIdx] = useState(0);
  const [scenePhase, setScenePhase] = useState<'prompt' | 'thinking' | 'answer'>('prompt');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [muted, setMuted] = useState(false);
  const [voiceRate, setVoiceRate] = useState(0.92);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [teacherVoiceUri, setTeacherVoiceUri] = useState('');
  const [studentVoiceUri, setStudentVoiceUri] = useState('');

  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const animClockRef = useRef<number>(0);
  const runTokenRef = useRef<number>(0);
  const timeoutIdsRef = useRef<number[]>([]);

  const activeBeat = beats[beatIdx] || beats[0];

  const clearScheduledTimers = useCallback(() => {
    for (const id of timeoutIdsRef.current) {
      window.clearTimeout(id);
    }
    timeoutIdsRef.current = [];
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timeoutIdsRef.current.push(id);
    return id;
  }, []);

  // Preload mascot & classroom assets
  useEffect(() => {
    let active = true;
    loadMascotVideoAssets()
      .then((loaded) => {
        if (active) setAssets(loaded);
      })
      .catch((err) => {
        if (active) setAssetError(err instanceof Error ? err.message : 'Could not load video assets.');
      });
    return () => {
      active = false;
    };
  }, []);

  // Track Fullscreen API state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement === containerRef.current));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Load distinct Male Teacher (Chiku) & Female Student (Anaya) voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (!list.length) return;
      setVoices(list);
      const malePick = pickMaleTeacherVoice(list);
      setTeacherVoiceUri((prev) =>
        prev && list.some((v) => v.voiceURI === prev) ? prev : malePick?.voiceURI || list[0].voiceURI
      );
      const femalePick = pickFemaleStudentVoice(list, malePick?.voiceURI);
      setStudentVoiceUri((prev) =>
        prev && list.some((v) => v.voiceURI === prev)
          ? prev
          : femalePick?.voiceURI || list[0].voiceURI
      );
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const hasIndianVoice = useMemo(
    () =>
      voices.some(
        (v) =>
          v.lang.toLowerCase().includes('en-in') ||
          /india|indian|neerja|heera|ravi|veena|rishi|prabhat|madhur|swara/i.test(v.name)
      ),
    [voices]
  );

  const stopSpeech = useCallback(() => {
    clearScheduledTimers();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore cancel errors
      }
    }
  }, [clearScheduledTimers]);

  /** Speaks one full sentence and resolves ONLY AFTER the voiceover finishes (or fallback timeout if muted/unsupported). */
  const speakSentenceAndWait = useCallback(
    (speaker: ActiveMascot, text: string, token: number): Promise<void> => {
      return new Promise((resolve) => {
        if (runTokenRef.current !== token) {
          resolve();
          return;
        }
        const words = text.split(/\s+/).filter(Boolean).length;
        const estimatedMs = Math.max(2400, Math.round((words / 2.2) * (1000 / Math.max(0.8, voiceRate))));

        if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
          scheduleTimer(resolve, estimatedMs);
          return;
        }

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };

        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }

        if (speaker === 'Chiku') {
          playSoftTeacherChirp();
        }

        const utterance = new SpeechSynthesisUtterance(text);
        const uri = speaker === 'Chiku' ? teacherVoiceUri : studentVoiceUri;
        const chosen =
          voices.find((v) => v.voiceURI === uri) ||
          (speaker === 'Chiku'
            ? pickMaleTeacherVoice(voices)
            : pickFemaleStudentVoice(voices, teacherVoiceUri));
        if (chosen) {
          utterance.voice = chosen;
          utterance.lang = chosen.lang || 'en-IN';
        } else {
          utterance.lang = 'en-IN';
        }
        const meta = TEACHER_STUDENT_META[speaker];
        utterance.pitch = meta.pitch;
        utterance.rate = Math.max(0.78, Math.min(1.22, voiceRate + meta.rateOffset));
        utterance.volume = 1;

        utterance.onend = () => finish();
        utterance.onerror = () => finish();

        // Safety fallback in case a browser forgets to fire onend (generous so it never cuts off a real sentence!)
        scheduleTimer(finish, estimatedMs + 6500);

        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          scheduleTimer(finish, estimatedMs);
        }
      });
    },
    [muted, scheduleTimer, studentVoiceUri, teacherVoiceUri, voiceRate, voices]
  );

  const handleTestVoice = (speaker: ActiveMascot) => {
    runTokenRef.current += 1;
    const token = runTokenRef.current;
    const line =
      speaker === 'Chiku'
        ? 'Hello students! I am your robot teacher explaining today’s lesson clearly.'
        : 'Thank you teacher! I am Anaya, and I have the answer ready!';
    void speakSentenceAndWait(speaker, line, token);
  };

  // Voiceover-driven scene sequencer: ALWAYS waits until the current sentence finishes BEFORE moving to the next scene!
  useEffect(() => {
    if (!playing) return;
    runTokenRef.current += 1;
    const token = runTokenRef.current;
    const beat = beats[beatIdx];
    if (!beat) {
      setPlaying(false);
      return;
    }

    const advanceToNext = () => {
      if (runTokenRef.current !== token) return;
      if (beatIdx >= beats.length - 1) {
        setElapsedSec(totalDurationSec);
        setPlaying(false);
      } else {
        setScenePhase('prompt');
        setBeatIdx((i) => Math.min(beats.length - 1, i + 1));
      }
    };

    const runScene = async () => {
      animClockRef.current = 0;
      setScenePhase('prompt');
      if (beat.revealSpeaker && (beat.kind === 'fill_blank' || beat.kind === 'bonus_quiz')) {
        // 1. Wait for Teacher (Male) to finish reading the full blank / bonus quiz question
        await speakSentenceAndWait(beat.speaker, beat.line, token);
        if (runTokenRef.current !== token) return;

        // 2. Short thinking pause with animated countdown bar
        setScenePhase('thinking');
        await new Promise<void>((r) => scheduleTimer(r, 1200));
        if (runTokenRef.current !== token) return;

        // 3. Reveal answer & wait for Student (Female) to finish speaking the full answer
        setScenePhase('answer');
        const answerText =
          beat.kind === 'fill_blank' && beat.fillBlank
            ? beat.fillBlank.studentLine
            : beat.kind === 'bonus_quiz' && beat.bonusQuiz
              ? beat.bonusQuiz.studentLine
              : beat.line;
        await speakSentenceAndWait(beat.revealSpeaker, answerText, token);
        if (runTokenRef.current !== token) return;

        // 4. Brief breath before next scene
        await new Promise<void>((r) => scheduleTimer(r, 650));
        advanceToNext();
      } else {
        // Normal scene: finish full spoken sentence + natural 0.55s pause, then advance
        await speakSentenceAndWait(beat.speaker, beat.line, token);
        if (runTokenRef.current !== token) return;
        await new Promise<void>((r) => scheduleTimer(r, 550));
        advanceToNext();
      }
    };

    void runScene();

    return () => {
      if (runTokenRef.current === token) {
        runTokenRef.current += 1;
      }
      stopSpeech();
    };
  }, [beatIdx, beats, playing, scheduleTimer, speakSentenceAndWait, stopSpeech]);

  // Smooth 60fps visual animation loop synced to the active scene & reveal phase
  useEffect(() => {
    if (!assets) return;
    let lastTs = performance.now();

    const drawCurrent = (dt: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (playing) {
        animClockRef.current += dt;
      }

      // Map current scene + reveal phase smoothly into the 30s storyboard clock
      // so visuals NEVER jump to the next scene before the sentence finishes!
      const beat = beats[beatIdx] || beats[0];
      let visualSec: number;
      if (beat.revealSpeaker && (beat.kind === 'fill_blank' || beat.kind === 'bonus_quiz')) {
        if (scenePhase === 'prompt') {
          visualSec = beat.startSec + Math.min(beat.revealOffsetSec - 0.8, 0.25 + animClockRef.current);
        } else if (scenePhase === 'thinking') {
          visualSec = beat.startSec + Math.max(0.1, beat.revealOffsetSec - 0.6);
        } else {
          visualSec = beat.startSec + Math.min(beat.durationSec - 0.08, beat.revealOffsetSec + 0.1 + animClockRef.current * 0.45);
        }
      } else {
        visualSec = beat.startSec + Math.min(beat.durationSec - 0.08, 0.08 + animClockRef.current);
      }

      // Gently nudge overall progress bar smoothly within the current scene range
      if (playing) {
        setElapsedSec((prev) => {
          const targetMin = beat.startSec;
          const targetMax = beat.endSec - 0.05;
          if (prev < targetMin) return targetMin;
          if (prev >= targetMax) return targetMax;
          return Math.min(targetMax, prev + dt * 0.85);
        });
      }

      renderMascotVideoFrame(
        ctx,
        1280,
        720,
        playing ? visualSec : elapsedSec,
        beats,
        lesson,
        assets,
        syllabusTitle
      );
    };

    if (!playing) {
      drawCurrent(0);
      return;
    }

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      drawCurrent(dt);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [assets, beatIdx, beats, elapsedSec, lesson, playing, scenePhase, syllabusTitle]);

  // Reset when lesson changes
  useEffect(() => {
    runTokenRef.current += 1;
    stopSpeech();
    setPlaying(false);
    setBeatIdx(0);
    setScenePhase('prompt');
    setElapsedSec(0);
    animClockRef.current = 0;
  }, [lesson.id, stopSpeech]);

  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      stopSpeech();
    };
  }, [stopSpeech]);

  const handleTogglePlay = () => {
    if (playing) {
      runTokenRef.current += 1;
      stopSpeech();
      setPlaying(false);
      return;
    }
    if (elapsedSec >= totalDurationSec - 0.2 || (beatIdx >= beats.length - 1 && elapsedSec >= totalDurationSec - 0.5)) {
      setBeatIdx(0);
      setScenePhase('prompt');
      setElapsedSec(0);
      animClockRef.current = 0;
    }
    setPlaying(true);
  };

  const handleRestart = () => {
    runTokenRef.current += 1;
    stopSpeech();
    setBeatIdx(0);
    setScenePhase('prompt');
    setElapsedSec(0);
    animClockRef.current = 0;
    setPlaying(true);
  };

  const handleSeek = (sec: number) => {
    const clamped = Math.max(0, Math.min(totalDurationSec, sec));
    const idx = beats.findIndex((b) => clamped >= b.startSec && clamped < b.endSec);
    const targetIdx = idx === -1 ? beats.length - 1 : idx;
    runTokenRef.current += 1;
    stopSpeech();
    setBeatIdx(targetIdx);
    setScenePhase('prompt');
    setElapsedSec(clamped);
    animClockRef.current = 0;
  };

  const handleJumpToBeat = (beat: AnimatedBeat) => {
    runTokenRef.current += 1;
    stopSpeech();
    setBeatIdx(beat.index);
    setScenePhase('prompt');
    setElapsedSec(beat.startSec);
    animClockRef.current = 0;
    setPlaying(true);
  };

  const handleToggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen API
    }
  };

  const handleDownloadMp4 = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    setExportProgress(2);
    setExportStatus('Preparing voiceover...');
    try {
      const { blob, ext, hasVoiceover, voiceoverWarning } = await exportMascotVideoBlob({
        lesson,
        scenes,
        syllabusTitle,
        onProgress: setExportProgress,
        onStatus: setExportStatus,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Day_${lesson.dayNumber}_Chiku_Anaya_Video.${ext}`.replace(/[^a-zA-Z0-9._-]/g, '_');
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if (voiceoverWarning) {
        setExportError(voiceoverWarning);
      } else if (!hasVoiceover) {
        setExportError('Video downloaded without voiceover because audio encoding was unavailable.');
      } else if (ext !== 'mp4') {
        setExportError('Downloaded WebM (with voiceover) because this browser lacks MP4 encoding. Use Chrome, Edge, or Safari for MP4.');
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not export video.');
    } finally {
      setExporting(false);
      setExportStatus('');
    }
  };

  const progressPct = totalDurationSec > 0 ? (elapsedSec / totalDurationSec) * 100 : 0;
  const fillBlankBeat = beats.find((b) => b.kind === 'fill_blank');
  const bonusQuizBeat = beats.find((b) => b.kind === 'bonus_quiz');

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
      {/* Compact Header Bar */}
      <div className="px-5 py-3 bg-[#0B1B4A] text-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold text-sky-300">
            Topic &amp; Sub-topic Video ({beats.length} scenes · {formatVideoTime(totalDurationSec)}) · Board matches full subtitle sentence
          </div>
          <div className="text-sm font-bold text-white mt-0.5">
            {syllabusTitle ? `${syllabusTitle} — ` : ''}Day {lesson.dayNumber}: {lesson.title}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canGenerate && onGenerateScript && (
            <button
              type="button"
              onClick={onGenerateScript}
              disabled={generating || exporting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-sky-500/20 border border-sky-300/40 text-sky-100 rounded-lg hover:bg-sky-500/30 cursor-pointer disabled:opacity-50"
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {generating ? 'Writing Script...' : scenes?.length ? 'Refresh Topic Video' : 'Generate Topic Video'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleDownloadMp4()}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#00A8E8] text-[#06102E] rounded-lg hover:bg-sky-300 cursor-pointer disabled:opacity-60"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            {exporting ? `${exportStatus || 'Encoding MP4'} ${exportProgress}%` : 'Download MP4 (With Voice)'}
          </button>
        </div>
      </div>

      {/* Real Fullscreen-Capable Animated Video Player Viewport */}
      <div
        ref={containerRef}
        className={`relative bg-black flex flex-col justify-center group select-none ${
          isFullscreen ? 'w-screen h-screen' : 'w-full aspect-video'
        }`}
      >
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          onClick={handleTogglePlay}
          className={`w-full h-full object-contain cursor-pointer ${!assets ? 'opacity-0' : 'opacity-100'}`}
        />

        {!assets && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#06102E] text-white gap-2">
            {assetError ? (
              <span className="text-xs text-red-300">{assetError}</span>
            ) : (
              <>
                <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                <span className="text-xs text-slate-300">Loading animated classroom video...</span>
              </>
            )}
          </div>
        )}

        {/* Crisp YouTube-style Center Play Button when Paused */}
        {assets && !playing && (
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label="Play 30-second video"
            className="absolute inset-0 m-auto w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-red-600/95 hover:bg-red-500 text-white flex items-center justify-center shadow-2xl transition-transform hover:scale-105 cursor-pointer"
          >
            <Play className="w-8 h-8 sm:w-10 sm:h-10 ml-1 fill-white" />
          </button>
        )}

        {/* YouTube-Style Bottom Scrubber & Fullscreen Control Overlay */}
        <div
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 sm:px-4 pt-6 pb-2.5 transition-opacity duration-200 ${
            playing ? 'opacity-90 group-hover:opacity-100' : 'opacity-100'
          }`}
        >
          <div className="relative flex items-center h-4">
            <div className="w-full h-1.5 bg-white/30 rounded-full overflow-hidden">
              <div
                className="h-full bg-red-500 rounded-full"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            {fillBlankBeat && totalDurationSec > 0 && (
              <span
                className="absolute w-1.5 h-3 bg-amber-300 rounded-xs -translate-x-1/2 pointer-events-none"
                style={{ left: `${(fillBlankBeat.startSec / totalDurationSec) * 100}%` }}
                title="Fill in the Blanks"
              />
            )}
            {bonusQuizBeat && totalDurationSec > 0 && (
              <span
                className="absolute w-1.5 h-3 bg-emerald-400 rounded-xs -translate-x-1/2 pointer-events-none"
                style={{ left: `${(bonusQuizBeat.startSec / totalDurationSec) * 100}%` }}
                title="Bonus Video Quiz"
              />
            )}
            <input
              type="range"
              min={0}
              max={totalDurationSec}
              step={0.1}
              value={elapsedSec}
              onChange={(e) => handleSeek(Number(e.target.value))}
              aria-label="Seek video timeline"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-white mt-1">
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="p-1.5 hover:bg-white/15 rounded-lg cursor-pointer"
                aria-label={playing ? 'Pause video' : 'Play video'}
              >
                {playing ? <Pause className="w-4 h-4 sm:w-5 sm:h-5" /> : <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-white" />}
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="p-1.5 hover:bg-white/15 rounded-lg cursor-pointer"
                title="Restart"
                aria-label="Restart video"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMuted((m) => {
                    const next = !m;
                    if (next) stopSpeech();
                    return next;
                  });
                }}
                className="p-1.5 hover:bg-white/15 rounded-lg cursor-pointer"
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              >
                {muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <span className="font-mono text-xs text-white/90">
                Scene {beatIdx + 1}/{beats.length} · {formatVideoTime(elapsedSec)} / {formatVideoTime(totalDurationSec)}
              </span>
              <span className="hidden sm:inline text-xs text-sky-300 font-medium truncate max-w-[200px]">
                · {activeBeat.stage}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium hover:bg-white/15 rounded-lg cursor-pointer"
                title={isFullscreen ? 'Exit Full Screen' : 'Play Full Screen'}
                aria-label={isFullscreen ? 'Exit Full Screen' : 'Play Full Screen'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                <span className="hidden sm:inline">{isFullscreen ? 'Exit' : 'Full Screen'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Voice Controls & Scene Jump Strip */}
      <div className="p-4 bg-[#F8FAFC] border-t border-slate-200 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div className="flex flex-wrap items-center gap-2 bg-sky-50/80 border border-sky-200 rounded-xl px-3 py-2 text-xs">
            <span className="font-bold text-[#0284C7] shrink-0">Chiku (Teacher · Male):</span>
            <select
              value={teacherVoiceUri}
              onChange={(e) => setTeacherVoiceUri(e.target.value)}
              className="flex-1 min-w-[130px] px-2 py-1 bg-white border border-sky-200 rounded-lg text-xs text-slate-800"
            >
              {voices.length === 0 && <option value="">Male Teacher Voice</option>}
              {voices.map((v) => (
                <option key={`t-${v.voiceURI}`} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleTestVoice('Chiku')}
              disabled={muted}
              className="px-2.5 py-1 bg-[#0284C7] text-white font-semibold rounded-lg hover:bg-sky-700 cursor-pointer disabled:opacity-50"
            >
              Test
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-violet-50/80 border border-violet-200 rounded-xl px-3 py-2 text-xs">
            <span className="font-bold text-[#7C3AED] shrink-0">Anaya (Student · Female):</span>
            <select
              value={studentVoiceUri}
              onChange={(e) => setStudentVoiceUri(e.target.value)}
              className="flex-1 min-w-[130px] px-2 py-1 bg-white border border-violet-200 rounded-lg text-xs text-slate-800"
            >
              {voices.length === 0 && <option value="">Female Student Voice</option>}
              {voices.map((v) => (
                <option key={`s-${v.voiceURI}`} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleTestVoice('Anaya')}
              disabled={muted}
              className="px-2.5 py-1 bg-[#7C3AED] text-white font-semibold rounded-lg hover:bg-violet-700 cursor-pointer disabled:opacity-50"
            >
              Test
            </button>
          </div>
        </div>

        {/* Clickable Chapter / Scene Strip */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {beats.map((b) => {
            const isCurrent = b.index === beatIdx;
            const accent =
              b.kind === 'fill_blank'
                ? '#D97706'
                : b.kind === 'bonus_quiz'
                  ? '#16A34A'
                  : TEACHER_STUDENT_META[b.speaker].accent;
            return (
              <button
                key={b.index}
                type="button"
                onClick={() => handleJumpToBeat(b)}
                className={`text-left px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                  isCurrent ? 'bg-white border-[#0B1B4A] shadow-xs' : 'bg-white/60 border-slate-200 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-bold" style={{ color: accent }}>
                  <span className="truncate">
                    {b.kind === 'fill_blank'
                      ? 'Blanks'
                      : b.kind === 'bonus_quiz'
                        ? 'Quiz'
                        : b.speaker === 'Chiku'
                          ? 'Teacher'
                          : 'Student'}
                  </span>
                  <span className="font-mono text-slate-400">{b.startSec}s</span>
                </div>
                <div className="text-[11px] text-slate-700 font-medium truncate mt-0.5">{b.stage}</div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            {voiceoverTone || 'Voiceover finishes each subtitle sentence before moving to the next screen.'}
            {!hasIndianVoice && voices.length > 0
              ? ' · Tip: install English (India) voices in your OS/browser for the closest accent.'
              : ''}
          </span>
          <div className="flex items-center gap-2">
            <label className="text-slate-600 font-medium">Pace:</label>
            <select
              value={String(voiceRate)}
              onChange={(e) => setVoiceRate(Number(e.target.value))}
              className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] text-slate-800"
            >
              <option value="0.84">Calm</option>
              <option value="0.92">Smooth</option>
              <option value="1.0">Normal</option>
              <option value="1.1">Lively</option>
            </select>
          </div>
        </div>
        {exportError && <div className="text-xs text-red-700 font-medium">{exportError}</div>}
      </div>
    </div>
  );
}
