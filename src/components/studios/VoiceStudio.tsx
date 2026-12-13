import React, { useRef, useState } from 'react';
import { Download, Mic, Square, Upload, Volume2 } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface VoiceStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

const VOICES = [
  { id: 'Kore', label: 'Kore — Chaleureuse et claire' },
  { id: 'Puck', label: 'Puck — Dynamique et vive' },
  { id: 'Charon', label: 'Charon — Posée et narrative' },
  { id: 'Fenrir', label: 'Fenrir — Grave et affirmée' },
  { id: 'Zephyr', label: 'Zephyr — Douce et fluide' },
];

export const VoiceStudio: React.FC<VoiceStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [tab, setTab] = useState<'tts' | 'podcast' | 'transcribe'>('tts');

  // TTS state
  const [voiceName, setVoiceName] = useState('Kore');
  const [style, setStyle] = useState('Narration professionnelle claire et chaleureuse');
  const [text, setText] = useState('');
  const [s1Name, setS1Name] = useState('Amina');
  const [s1Text, setS1Text] = useState('');
  const [s2Name, setS2Name] = useState('Koffi');
  const [s2Text, setS2Text] = useState('');
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null);

  // Transcribe state
  const [task, setTask] = useState<'transcribe' | 'translate_fr' | 'translate_en' | 'clean_summary'>('transcribe');
  const [recording, setRecording] = useState(false);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMime, setAudioMime] = useState('audio/webm');
  const [audioLabel, setAudioLabel] = useState<string | null>(null);
  const [transcript, setTranscript] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const handleGenerateTts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setLoading(true);
    setError(null);

    const res = await safeFetch<{ audioDataUrl: string; user: UserProfile }>('/api/studios/voice/tts', {
      method: 'POST',
      body: JSON.stringify({
        mode: tab === 'podcast' ? 'podcast' : 'single',
        text,
        voiceName,
        style,
        speaker1Name: s1Name,
        speaker1Text: s1Text,
        speaker2Name: s2Name,
        speaker2Text: s2Text,
        projectId,
      }),
    });

    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur de synthèse vocale.');
      return;
    }
    setAudioDataUrl(res.data.audioDataUrl);
    onUserRefresh(res.data.user);
  };

  const handleAudioFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5_000_000) {
      setError('Fichier audio limité à 5 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      setAudioBase64(url.split(',')[1] || '');
      setAudioMime(file.type || 'audio/mp3');
      setAudioLabel(file.name);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const url = String(reader.result || '');
          setAudioBase64(url.split(',')[1] || '');
          setAudioMime(blob.type || 'audio/webm');
          setAudioLabel(`Enregistrement micro (${Math.round(blob.size / 1024)} Ko)`);
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = mr;
      mr.start();
      setRecording(true);
      setError(null);
    } catch {
      setError('Accès au microphone refusé ou indisponible.');
    }
  };

  const handleTranscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    if (!audioBase64) return;
    setLoading(true);
    setError(null);

    const res = await safeFetch<{ transcript: string; user: UserProfile }>('/api/studios/voice/transcribe', {
      method: 'POST',
      body: JSON.stringify({ audioBase64, mimeType: audioMime, task, projectId }),
    });

    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur lors de la transcription.');
      return;
    }
    setTranscript(res.data.transcript);
    onUserRefresh(res.data.user);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold">NIONSO Voice Studio</h1>
          <p className="text-xs opacity-75">Synthèse vocale WAV haute fidélité, dialogue podcast à 2 voix et transcription/traduction audio.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('tts')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === 'tts' ? 'bg-[#3B2A1A] text-[#FFF8E7]' : 'border border-[#C9A227]/30 bg-white dark:bg-[#1E1912]'
            }`}
          >
            Voix off / Narration (3 cr.)
          </button>
          <button
            type="button"
            onClick={() => setTab('podcast')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === 'podcast' ? 'bg-[#3B2A1A] text-[#FFF8E7]' : 'border border-[#C9A227]/30 bg-white dark:bg-[#1E1912]'
            }`}
          >
            Podcast 2 voix (5 cr.)
          </button>
          <button
            type="button"
            onClick={() => setTab('transcribe')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === 'transcribe' ? 'bg-[#3B2A1A] text-[#FFF8E7]' : 'border border-[#C9A227]/30 bg-white dark:bg-[#1E1912]'
            }`}
          >
            Transcription / Traduction (2 cr.)
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900">{error}</div>}

      {tab !== 'transcribe' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleGenerateTts} className="space-y-4 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-6 dark:bg-[#1E1912]">
            {tab === 'tts' ? (
              <>
                <div>
                  <label className="text-[11px] font-medium opacity-75">Voix de synthèse</label>
                  <select
                    value={voiceName}
                    onChange={(e) => setVoiceName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                  >
                    {VOICES.map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-medium opacity-75">Style vocal</label>
                  <input
                    type="text"
                    value={style}
                    onChange={(e) => setStyle(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium opacity-75">Texte à prononcer</label>
                  <textarea
                    rows={5}
                    required
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Saisissez le texte à transformer en audio WAV…"
                    className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={s1Name}
                    onChange={(e) => setS1Name(e.target.value)}
                    placeholder="Intervenant 1"
                    className="rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                  />
                  <input
                    type="text"
                    value={s2Name}
                    onChange={(e) => setS2Name(e.target.value)}
                    placeholder="Intervenant 2"
                    className="rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                  />
                </div>
                <textarea
                  rows={3}
                  required
                  value={s1Text}
                  onChange={(e) => setS1Text(e.target.value)}
                  placeholder={`Réplique de ${s1Name}…`}
                  className="w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                />
                <textarea
                  rows={3}
                  required
                  value={s2Text}
                  onChange={(e) => setS2Text(e.target.value)}
                  placeholder={`Réponse de ${s2Name}…`}
                  className="w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                />
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#3B2A1A] py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-50 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
            >
              <Volume2 className="h-4 w-4" />
              <span>{loading ? 'Synthèse WAV en cours…' : 'Générer l’audio'}</span>
            </button>
          </form>

          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#C9A227]/30 bg-white/95 p-6 text-center lg:col-span-6 dark:bg-[#1E1912]">
            {audioDataUrl ? (
              <div className="w-full space-y-4">
                <div className="text-xs font-semibold text-[#B8860B]">Audio WAV prêt · Généré par IA</div>
                <audio controls src={audioDataUrl} className="w-full" />
                <a
                  href={audioDataUrl}
                  download="nionso-voix.wav"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F2B705] px-4 py-2 text-xs font-semibold text-[#3B2A1A]"
                >
                  <Download className="h-4 w-4" />
                  <span>Télécharger (.wav)</span>
                </a>
              </div>
            ) : (
              <div className="text-xs opacity-60">
                <Volume2 className="mx-auto mb-2 h-8 w-8 text-[#B8860B]" />
                <span>Votre lecteur audio WAV apparaîtra ici après génération.</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleTranscribe} className="space-y-4 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-5 dark:bg-[#1E1912]">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={toggleRecording}
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold ${
                  recording ? 'bg-red-600 text-white' : 'bg-[#F2B705] text-[#3B2A1A]'
                }`}
              >
                {recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
                <span>{recording ? 'Arrêter micro' : 'Enregistrer'}</span>
              </button>

              <label className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C9A227]/35 py-2.5 text-xs font-semibold">
                <Upload className="h-4 w-4" />
                <span>Importer audio</span>
                <input type="file" accept="audio/*" onChange={handleAudioFile} className="hidden" />
              </label>
            </div>

            {audioLabel && <div className="rounded-xl bg-[#FFF8E7] p-2.5 text-xs dark:bg-[#262016]">Source : {audioLabel}</div>}

            <div>
              <label className="text-[11px] font-medium opacity-75">Traitement souhaité</label>
              <select
                value={task}
                onChange={(e) => setTask(e.target.value as typeof task)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
              >
                <option value="transcribe">Transcription fidèle</option>
                <option value="translate_fr">Transcription + traduction en Français</option>
                <option value="translate_en">Transcription + traduction en Anglais</option>
                <option value="clean_summary">Transcription + résumé & points d’action</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={loading || !audioBase64}
              className="w-full rounded-xl bg-[#3B2A1A] py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-50 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
            >
              {loading ? 'Transcription en cours…' : 'Transcrire avec Gemini'}
            </button>
          </form>

          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-7 dark:bg-[#1E1912]">
            <h2 className="font-display text-sm font-bold">Texte transcrit</h2>
            <textarea
              readOnly
              value={transcript}
              placeholder="La transcription apparaîtra ici…"
              className="mt-3 min-h-[240px] w-full rounded-xl border border-[#C9A227]/20 bg-[#FFFDF7] p-3 text-sm dark:bg-[#17130D]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
