import React, { useEffect, useRef, useState } from 'react';
import { Download, Film, Loader2, Pause, Play, Video } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface VideoScene {
  sceneNumber: number;
  headline: string;
  visualDirection: string;
  subtitleText: string;
  durationSec: number;
  bgHex: string;
  accentHex: string;
  motion: 'zoom_in' | 'pan_right' | 'pulse' | 'fade';
}

interface VideoStudioResult {
  jobId?: string;
  title: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  style: string;
  totalDurationSec: number;
  narrationScript: string;
  scenes: VideoScene[];
  srtSubtitles: string;
  editingNotes: string;
  narrationAudioDataUrl: string;
  model: string;
}

interface VideoJobSummary {
  id: string;
  title: string;
  aspect_ratio: string;
  style: string;
  status: string;
  progress_pct: number;
  model_used: string;
  created_at: string;
}

interface VideoStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

export const VideoStudio: React.FC<VideoStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [style, setStyle] = useState('Cinématique chaleureux');
  const [prompt, setPrompt] = useState('');
  const [withNarrationAudio, setWithNarrationAudio] = useState(true);
  const [loading, setLoading] = useState(false);
  const [recordingWebm, setRecordingWebm] = useState(false);
  const [result, setResult] = useState<VideoStudioResult | null>(null);
  const [jobs, setJobs] = useState<VideoJobSummary[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<number | null>(null);

  const loadJobs = async () => {
    if (!user) return;
    const res = await safeFetch<{ jobs: VideoJobSummary[] }>('/api/studios/video/jobs');
    if (res.ok && res.data) setJobs(res.data.jobs);
  };

  useEffect(() => {
    void loadJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const drawFrameAt = (ctx: CanvasRenderingContext2D, w: number, h: number, data: VideoStudioResult, elapsedSec: number) => {
    const total = Math.max(1, data.totalDurationSec);
    const loopT = elapsedSec % total;
    let acc = 0;
    let current = data.scenes[0];
    let localProgress = 0;
    for (const sc of data.scenes) {
      if (loopT >= acc && loopT < acc + sc.durationSec) {
        current = sc;
        localProgress = (loopT - acc) / Math.max(0.5, sc.durationSec);
        break;
      }
      acc += sc.durationSec;
    }
    if (!current) return;

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, current.bgHex || '#1A140E');
    grad.addColorStop(1, '#0F0C08');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Kinetic accent circle
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = current.accentHex || '#F2B705';
    const radius =
      current.motion === 'pulse'
        ? Math.min(w, h) * (0.28 + 0.06 * Math.sin(localProgress * Math.PI * 2))
        : Math.min(w, h) * (0.25 + 0.12 * localProgress);
    const offsetX = current.motion === 'pan_right' ? w * (0.3 + 0.4 * localProgress) : w * 0.5;
    ctx.beginPath();
    ctx.arc(offsetX, h * 0.44, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Scene indicator
    ctx.fillStyle = current.accentHex || '#F2B705';
    ctx.font = `600 ${Math.round(w * 0.022)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`${data.title.toUpperCase()}  ·  SCÈNE ${current.sceneNumber}`, w / 2, h * 0.14);

    // Main kinetic headline
    ctx.fillStyle = '#FFF8E7';
    ctx.font = `700 ${Math.round(w * 0.048)}px sans-serif`;
    const scaleFactor = current.motion === 'zoom_in' ? 0.96 + 0.08 * localProgress : 1;
    ctx.save();
    ctx.translate(w / 2, h * 0.46);
    ctx.scale(scaleFactor, scaleFactor);
    ctx.fillText(current.headline.slice(0, 48), 0, 0, w * 0.84);
    ctx.restore();

    // Subtitle bar
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.fillRect(w * 0.08, h * 0.74, w * 0.84, h * 0.14);
    ctx.fillStyle = '#FFF8E7';
    ctx.font = `500 ${Math.round(w * 0.028)}px sans-serif`;
    ctx.fillText(current.subtitleText.slice(0, 82), w / 2, h * 0.825, w * 0.78);

    // AI label watermark
    ctx.fillStyle = 'rgba(255,248,231,0.55)';
    ctx.font = `500 ${Math.round(w * 0.018)}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText('Généré par IA · NIONSO Video Studio', w * 0.96, h * 0.95);
  };

  useEffect(() => {
    if (!result || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!isPlaying) {
      drawFrameAt(ctx, canvas.width, canvas.height, result, 0.4);
      return;
    }

    const start = performance.now();
    const loop = (now: number) => {
      const elapsed = (now - start) / 1000;
      drawFrameAt(ctx, canvas.width, canvas.height, result, elapsed);
      animRef.current = requestAnimationFrame(loop);
    };
    animRef.current = requestAnimationFrame(loop);
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [result, isPlaying]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setError(null);
    setLoading(true);
    setIsPlaying(false);

    const res = await safeFetch<VideoStudioResult & { user?: UserProfile }>('/api/studios/video', {
      method: 'POST',
      body: JSON.stringify({ aspectRatio, style, prompt, withNarrationAudio, projectId }),
    });
    setLoading(false);

    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur Video Studio.');
      return;
    }
    if (res.data.user) onUserRefresh(res.data.user);
    setResult(res.data);
    setIsPlaying(true);
    void loadJobs();
  };

  const handleExportWebm = async () => {
    if (!result || !canvasRef.current || typeof MediaRecorder === 'undefined') {
      setError('Export WebM non supporté par ce navigateur.');
      return;
    }
    setRecordingWebm(true);
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setRecordingWebm(false);
      return;
    }

    const stream = canvas.captureStream(24);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${result.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webm`;
      a.click();
      URL.revokeObjectURL(url);
      setRecordingWebm(false);
    };

    recorder.start();
    const totalMs = Math.min(20000, Math.max(4000, result.totalDurationSec * 1000));
    const start = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = (performance.now() - start) / 1000;
      drawFrameAt(ctx, canvas.width, canvas.height, result, elapsed);
      if (performance.now() - start >= totalMs) {
        window.clearInterval(timer);
        recorder.stop();
      }
    }, 42);
  };

  const downloadSrt = () => {
    if (!result) return;
    const blob = new Blob([result.srtSubtitles], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const dims = aspectRatio === '9:16' ? { w: 450, h: 800 } : aspectRatio === '1:1' ? { w: 640, h: 640 } : { w: 800, h: 450 };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 font-display text-lg font-bold">
          <Film className="h-5 w-5 text-[#B8860B]" />
          <span>Video Studio — Storyboard, Montage & Rendu WebM</span>
        </h1>
        <p className="text-xs opacity-75">
          Scénario, découpage par scènes, sous-titres SRT, voix-off TTS optionnelle et export vidéo animée WebM (4 crédits).
        </p>
      </div>

      {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

      <form onSubmit={handleGenerate} className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
        <div className="grid gap-3 sm:grid-cols-3">
          <select
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}
            className="rounded-xl border border-[#C9A227]/35 px-3 py-2 font-medium dark:bg-[#262016]"
          >
            <option value="16:9">16:9 Paysage (YouTube / Web)</option>
            <option value="9:16">9:16 Vertical (Reels / TikTok / Shorts)</option>
            <option value="1:1">1:1 Carré (Instagram / LinkedIn)</option>
          </select>
          <input
            type="text"
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            placeholder="Style visuel (ex. Documentaire, Pub dynamique)"
            className="rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
          />
          <label className="flex items-center justify-between rounded-xl border border-[#C9A227]/25 px-3 py-2">
            <span>Inclure voix-off audio TTS</span>
            <input
              type="checkbox"
              checked={withNarrationAudio}
              onChange={(e) => setWithNarrationAudio(e.target.checked)}
              className="accent-[#B8860B]"
            />
          </label>
        </div>

        <textarea
          required
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Décrivez votre vidéo : sujet, message clé, public cible, ambiance..."
          className="w-full rounded-xl border border-[#C9A227]/35 p-3 dark:bg-[#262016]"
        />

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-[#3B2A1A] px-4 py-2.5 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
          <span>{loading ? 'Création du storyboard et montage…' : 'Produire la vidéo (4 cr.)'}</span>
        </button>
      </form>

      {result && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-4 text-xs lg:col-span-7 dark:bg-[#1E1912]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold">{result.title} · {result.totalDurationSec}s</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#F2B705] px-3 py-1.5 font-semibold text-[#3B2A1A]"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{isPlaying ? 'Pause' : 'Lire'}</span>
                </button>
                <button
                  type="button"
                  disabled={recordingWebm}
                  onClick={handleExportWebm}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#14532D] px-3 py-1.5 font-semibold text-white"
                >
                  {recordingWebm ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  <span>{recordingWebm ? 'Rendu WebM…' : 'Télécharger .WebM'}</span>
                </button>
                <button type="button" onClick={downloadSrt} className="rounded-xl border border-[#C9A227]/35 px-3 py-1.5 font-semibold">
                  Sous-titres .SRT
                </button>
              </div>
            </div>

            <div className="flex justify-center rounded-xl bg-[#110D09] p-3">
              <canvas
                ref={canvasRef}
                width={dims.w}
                height={dims.h}
                className="max-h-[420px] w-auto max-w-full rounded-lg border border-white/10"
              />
            </div>

            {result.narrationAudioDataUrl && (
              <div className="rounded-xl bg-[#FFF8E7] p-3 dark:bg-[#262016]">
                <div className="mb-1 font-semibold">Voix-off générée par IA :</div>
                <audio controls src={result.narrationAudioDataUrl} className="w-full" />
              </div>
            )}

            <div className="text-[11px] opacity-70">
              Modèle : {result.model} · Rendu WebM client propulsé par IA (les rendus vidéo neuronaux cloud Veo nécessitent une clé API payante).
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-4 text-xs lg:col-span-5 dark:bg-[#1E1912]">
            <h2 className="font-display text-sm font-bold">Storyboard & Voix-off</h2>
            <p className="rounded-xl bg-[#FFF8E7] p-3 leading-relaxed dark:bg-[#262016]">{result.narrationScript}</p>
            <div className="divide-y divide-[#C9A227]/20">
              {result.scenes.map((sc) => (
                <div key={sc.sceneNumber} className="py-2.5">
                  <div className="font-semibold">
                    Scène {sc.sceneNumber} ({sc.durationSec}s) · {sc.headline}
                  </div>
                  <div className="opacity-75">{sc.visualDirection}</div>
                  <div className="mt-1 italic opacity-85">« {sc.subtitleText} »</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {jobs.length > 0 && (
        <div className="rounded-2xl border border-[#C9A227]/25 bg-white/80 p-4 text-xs dark:bg-[#1E1912]">
          <div className="font-display text-sm font-bold">File des productions vidéo ({jobs.length})</div>
          <div className="mt-2 divide-y divide-[#C9A227]/15">
            {jobs.map((j) => (
              <div key={j.id} className="flex items-center justify-between py-2">
                <span>{j.title} · {j.aspect_ratio} · {j.style}</span>
                <span className="tabular-nums opacity-75">{j.status} ({j.progress_pct}%)</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
