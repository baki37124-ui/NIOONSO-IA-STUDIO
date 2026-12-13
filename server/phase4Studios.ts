import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { wrapUntrustedContext } from './security.ts';
import { runVoiceTTS } from './studios.ts';

function getGeminiClient(apiKeyOverride?: string): GoogleGenAI {
  const apiKey = apiKeyOverride || process.env.GEMINI_API_KEY || '';
  if (!apiKey) {
    throw new Error('Clé serveur Gemini manquante (GEMINI_API_KEY).');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function langDirective(lang: string): string {
  switch (lang) {
    case 'en':
      return 'Respond in clear, creative English.';
    case 'ln':
      return 'Réponds en lingala naturel et clair (mention bêta).';
    case 'sw':
      return 'Réponds en swahili naturel et clair (mention bêta).';
    case 'lua':
      return 'Réponds en tshiluba naturel et clair (mention bêta).';
    case 'kg':
      return 'Réponds en kikongo naturel et clair (mention bêta).';
    default:
      return 'Réponds en français élégant, créatif et structuré.';
  }
}

async function generateResilient(
  ai: GoogleGenAI,
  params: {
    contents: string;
    systemInstruction: string;
    responseMimeType?: string;
    responseSchema?: unknown;
    useXHigh?: boolean;
  }
): Promise<{ text: string; modelUsed: string }> {
  const buildConfig = (withThinking: boolean, withSchema: boolean) => ({
    systemInstruction: withSchema
      ? params.systemInstruction
      : `${params.systemInstruction}\nIMPORTANT: Retourne uniquement un objet JSON valide sans texte ni balise markdown autour.`,
    ...(params.responseMimeType ? { responseMimeType: params.responseMimeType } : {}),
    ...(withSchema && params.responseSchema ? { responseSchema: params.responseSchema as never } : {}),
    ...(withThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
  });

  const isTransient = (err: unknown) => {
    const msg = String((err as Error)?.message || err);
    return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|fetch failed|ECONNRESET|ETIMEDOUT/i.test(msg);
  };

  const plan: { model: string; thinking: boolean; schema: boolean; label: string }[] = [
    { model: 'gemini-4-hydrogen', thinking: Boolean(params.useXHigh), schema: true, label: 'gemini-4-hydrogen' },
    { model: 'gemini-3.1-flash-lite', thinking: false, schema: true, label: 'gemini-3.1-flash-lite (repli)' },
    { model: 'gemini-4-hydrogen', thinking: false, schema: true, label: 'gemini-4-hydrogen (repli)' },
    { model: 'gemini-3.1-flash-lite', thinking: false, schema: false, label: 'gemini-3.1-flash-lite (repli haute disponibilité)' },
    { model: 'gemini-4-hydrogen', thinking: false, schema: false, label: 'gemini-4-hydrogen (repli haute disponibilité)' },
  ];

  let lastErr: unknown = null;
  for (let i = 0; i < plan.length; i++) {
    const step = plan[i];
    try {
      const res = await ai.models.generateContent({
        model: step.model,
        contents: params.contents,
        config: buildConfig(step.thinking, step.schema),
      });
      return { text: (res.text || '').trim(), modelUsed: step.label };
    } catch (err) {
      lastErr = err;
      if (!isTransient(err)) throw err;
      if (i < plan.length - 1) {
        const waitMs = 1500 * (i + 1) + Math.floor(Math.random() * 500);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }
  const msg = String((lastErr as Error)?.message || lastErr || '');
  if (/503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(msg)) {
    throw new Error('Les serveurs IA sont momentanément surchargés (pic de demande). Veuillez réessayer dans quelques secondes.');
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw.trim()) as T;
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

// ==================== 1. VIDEO STUDIO (STORYBOARD, SCRIPT, SRT & TTS NARRATION) ====================
export interface VideoScene {
  sceneNumber: number;
  headline: string;
  visualDirection: string;
  subtitleText: string;
  durationSec: number;
  bgHex: string;
  accentHex: string;
  motion: 'zoom_in' | 'pan_right' | 'pulse' | 'fade';
}

export interface VideoStudioResult {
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
  provider: string;
}

function formatSrtTime(sec: number): string {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function buildSrtFromScenes(scenes: VideoScene[]): string {
  let cursor = 0;
  return scenes
    .map((sc, idx) => {
      const dur = Math.max(2, Math.min(12, Number(sc.durationSec) || 4));
      const start = formatSrtTime(cursor);
      cursor += dur;
      const end = formatSrtTime(cursor);
      return `${idx + 1}\n${start} --> ${end}\n${sc.subtitleText || sc.headline}\n`;
    })
    .join('\n');
}

export async function runVideoStudio(params: {
  apiKey?: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  style: string;
  prompt: string;
  withNarrationAudio?: boolean;
  projectMemory?: string;
  userLang: string;
}): Promise<VideoStudioResult> {
  const ai = getGeminiClient(params.apiKey);

  const sys = [
    'Tu es NIONSO Video Studio (Himara Group), réalisateur, scénariste et monteur vidéo d’élite.',
    `Format cible : ${params.aspectRatio}. Style : ${params.style}.`,
    langDirective(params.userLang),
    'Produis un storyboard complet de 4 à 6 scènes rythmées (3 à 6 secondes par scène) avec titres visuels percutants, indications de caméra, couleurs hex harmonieuses (contraste élevé sur fond sombre/chaud), texte de sous-titre et script de voix-off fluide.',
    'Format JSON exact attendu : {"title":"...","narrationScript":"...","editingNotes":"...","scenes":[{"sceneNumber":1,"headline":"...","visualDirection":"...","subtitleText":"...","durationSec":4,"bgHex":"#1A140E","accentHex":"#F2B705","motion":"zoom_in"}]}.',
    params.projectMemory ? wrapUntrustedContext('project_memory', params.projectMemory) : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateResilient(ai, {
    contents: `Réalise le storyboard et le montage vidéo pour : ${params.prompt}`,
    systemInstruction: sys,
    useXHigh: true,
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        narrationScript: { type: Type.STRING },
        editingNotes: { type: Type.STRING },
        scenes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sceneNumber: { type: Type.INTEGER },
              headline: { type: Type.STRING },
              visualDirection: { type: Type.STRING },
              subtitleText: { type: Type.STRING },
              durationSec: { type: Type.INTEGER },
              bgHex: { type: Type.STRING },
              accentHex: { type: Type.STRING },
              motion: { type: Type.STRING },
            },
            required: ['sceneNumber', 'headline', 'visualDirection', 'subtitleText', 'durationSec', 'bgHex', 'accentHex', 'motion'],
          },
        },
      },
      required: ['title', 'narrationScript', 'editingNotes', 'scenes'],
    },
  });

  const parsed = safeParseJson<{
    title: string;
    narrationScript: string;
    editingNotes: string;
    scenes: VideoScene[];
  }>(response.text, {
    title: 'Production Vidéo NIONSO',
    narrationScript: params.prompt,
    editingNotes: 'Montage rythmé avec transitions douces.',
    scenes: [
      {
        sceneNumber: 1,
        headline: 'Introduction',
        visualDirection: 'Ouverture cinématique dorée',
        subtitleText: params.prompt.slice(0, 90),
        durationSec: 4,
        bgHex: '#1A140E',
        accentHex: '#F2B705',
        motion: 'zoom_in',
      },
    ],
  });

  const rawScenes = Array.isArray(parsed.scenes)
    ? parsed.scenes
    : Array.isArray((parsed as unknown as { storyboard?: VideoScene[] }).storyboard)
      ? (parsed as unknown as { storyboard: VideoScene[] }).storyboard
      : [];

  let normalizedScenes: VideoScene[] = rawScenes.slice(0, 8).map((s, i) => ({
    sceneNumber: s.sceneNumber || i + 1,
    headline: s.headline || `Scène ${i + 1}`,
    visualDirection: s.visualDirection || 'Plan large dynamique',
    subtitleText: s.subtitleText || s.headline || '',
    durationSec: Math.max(2, Math.min(10, Number(s.durationSec) || 4)),
    bgHex: /^#[0-9a-fA-F]{6}$/.test(s.bgHex || '') ? s.bgHex : '#1A140E',
    accentHex: /^#[0-9a-fA-F]{6}$/.test(s.accentHex || '') ? s.accentHex : '#F2B705',
    motion: (['zoom_in', 'pan_right', 'pulse', 'fade'].includes(s.motion) ? s.motion : 'zoom_in') as VideoScene['motion'],
  }));

  if (normalizedScenes.length === 0) {
    const snippet = params.prompt.trim().slice(0, 75) || 'Présentation NIONSO';
    normalizedScenes = [
      { sceneNumber: 1, headline: parsed.title || 'Ouverture', visualDirection: 'Plan large cinématique lumineux', subtitleText: snippet, durationSec: 4, bgHex: '#1A140E', accentHex: '#F2B705', motion: 'zoom_in' },
      { sceneNumber: 2, headline: 'Au cœur du sujet', visualDirection: 'Travelling latéral dynamique', subtitleText: (parsed.narrationScript || snippet).slice(0, 90), durationSec: 5, bgHex: '#142419', accentHex: '#F2B705', motion: 'pan_right' },
      { sceneNumber: 3, headline: 'Conclusion & Impact', visualDirection: 'Plan final élégant avec signature', subtitleText: 'NIONSO IA Studio · Himara Group', durationSec: 4, bgHex: '#1A140E', accentHex: '#C9A227', motion: 'fade' },
    ];
  }

  const totalDurationSec = normalizedScenes.reduce((acc, s) => acc + s.durationSec, 0);
  const srtSubtitles = buildSrtFromScenes(normalizedScenes);

  let narrationAudioDataUrl = '';
  if (params.withNarrationAudio && parsed.narrationScript) {
    try {
      const tts = await runVoiceTTS({
        apiKey: params.apiKey,
        mode: 'single',
        text: parsed.narrationScript.slice(0, 700),
        voiceName: 'Kore',
        style: 'Cinematic documentary narrator',
      });
      narrationAudioDataUrl = tts.audioDataUrl;
    } catch {
      narrationAudioDataUrl = '';
    }
  }

  return {
    title: parsed.title || 'Vidéo NIONSO',
    aspectRatio: params.aspectRatio,
    style: params.style,
    totalDurationSec,
    narrationScript: parsed.narrationScript || '',
    scenes: normalizedScenes,
    srtSubtitles,
    editingNotes: parsed.editingNotes || '',
    narrationAudioDataUrl,
    model: response.modelUsed,
    provider: 'google',
  };
}

// ==================== 2. MUSIC STUDIO (COMPOSITION + REAL WAV SYNTHESIS) ====================
export interface MusicNoteEvent {
  midi: number;
  beats: number;
  track: 'lead' | 'bass';
}

export interface MusicStudioResult {
  title: string;
  style: string;
  bpm: number;
  musicalKey: string;
  lyrics: string;
  chordProgression: string[];
  arrangementNotes: string;
  masteringTips: string;
  audioDataUrl: string;
  durationSec: number;
  model: string;
  provider: string;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function encodeMonoWav16(samples: Float32Array, sampleRate: number): Buffer {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-0.98, Math.min(0.98, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

function buildSynthesizedMusicWavDataUrl(bpm: number, leadNotes: MusicNoteEvent[], bassNotes: MusicNoteEvent[]): { dataUrl: string; durationSec: number } {
  const sampleRate = 22050;
  const safeBpm = Math.max(60, Math.min(180, bpm || 110));
  const beatDur = 60 / safeBpm;

  const computeTotalBeats = (arr: MusicNoteEvent[]) => arr.reduce((a, n) => a + Math.max(0.25, Math.min(4, n.beats || 1)), 0);
  const maxBeats = Math.min(64, Math.max(16, computeTotalBeats(leadNotes), computeTotalBeats(bassNotes)));
  const totalSec = Math.max(8, Math.min(30, maxBeats * beatDur));
  const totalSamples = Math.floor(totalSec * sampleRate);
  const mix = new Float32Array(totalSamples);

  const renderSequence = (seq: MusicNoteEvent[], isBass: boolean) => {
    let cursorSec = 0;
    const valid = seq.length > 0 ? seq : [{ midi: isBass ? 45 : 69, beats: 1, track: isBass ? 'bass' : 'lead' } as MusicNoteEvent];
    let idx = 0;
    while (cursorSec < totalSec) {
      const ev = valid[idx % valid.length];
      idx++;
      const durSec = Math.max(0.15, Math.min(2.5, (ev.beats || 1) * beatDur));
      const freq = midiToFreq(Math.max(36, Math.min(88, ev.midi || (isBass ? 45 : 69))));
      const startSample = Math.floor(cursorSec * sampleRate);
      const lenSamples = Math.min(totalSamples - startSample, Math.floor(durSec * sampleRate));

      for (let i = 0; i < lenSamples; i++) {
        const t = i / sampleRate;
        const envAttack = Math.min(1, t / 0.02);
        const envRelease = Math.min(1, (durSec - t) / 0.06);
        const env = Math.max(0, envAttack * envRelease);
        const phase = 2 * Math.PI * freq * t;
        // Warm harmonic blend (fundamental + 2nd harmonic)
        const wave = isBass
          ? 0.75 * Math.sin(phase) + 0.25 * Math.sin(phase * 2)
          : 0.65 * Math.sin(phase) + 0.25 * Math.sin(phase * 2) + 0.1 * Math.sin(phase * 3);
        mix[startSample + i] += wave * env * (isBass ? 0.28 : 0.34);
      }
      cursorSec += durSec;
    }
  };

  renderSequence(leadNotes, false);
  renderSequence(bassNotes, true);

  // Subtle rhythmic beat pulse every beat
  for (let b = 0; b * beatDur < totalSec; b++) {
    const startSample = Math.floor(b * beatDur * sampleRate);
    const len = Math.min(totalSamples - startSample, Math.floor(0.08 * sampleRate));
    const accent = b % 4 === 0 ? 0.22 : 0.12;
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const kickFreq = 110 * Math.exp(-t * 28) + 45;
      mix[startSample + i] += Math.sin(2 * Math.PI * kickFreq * t) * Math.exp(-t * 32) * accent;
    }
  }

  const wavBuffer = encodeMonoWav16(mix, sampleRate);
  return {
    dataUrl: `data:audio/wav;base64,${wavBuffer.toString('base64')}`,
    durationSec: Math.round(totalSec),
  };
}

export async function runMusicStudio(params: {
  apiKey?: string;
  mode: 'song' | 'jingle' | 'ambient' | 'instrumental';
  style: string;
  prompt: string;
  projectMemory?: string;
  userLang: string;
}): Promise<MusicStudioResult> {
  const ai = getGeminiClient(params.apiKey);

  const sys = [
    'Tu es NIONSO Music Studio (Himara Group), compositeur, parolier, arrangeur et ingénieur son.',
    `Mode : ${params.mode}. Style musical : ${params.style}.`,
    langDirective(params.userLang),
    'Compose une œuvre originale structurée avec paroles, grille d’accords, BPM, tonalité, conseils de mixage/mastering ET deux séquences de notes MIDI musicales harmonieuses ("leadNotes" MIDI 60..81 et "bassNotes" MIDI 40..55, 8 à 16 notes chacune) pour synthèse audio WAV immédiate.',
    'Format JSON exact : {"title":"...","bpm":112,"musicalKey":"...","lyrics":"...","chordProgression":["C","G","Am","F"],"arrangementNotes":"...","masteringTips":"...","leadNotes":[{"midi":64,"beats":1}],"bassNotes":[{"midi":48,"beats":2}]}.',
    params.projectMemory ? wrapUntrustedContext('project_memory', params.projectMemory) : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateResilient(ai, {
    contents: `Crée la composition musicale suivante : ${params.prompt}`,
    systemInstruction: sys,
    useXHigh: true,
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        bpm: { type: Type.INTEGER },
        musicalKey: { type: Type.STRING },
        lyrics: { type: Type.STRING },
        chordProgression: { type: Type.ARRAY, items: { type: Type.STRING } },
        arrangementNotes: { type: Type.STRING },
        masteringTips: { type: Type.STRING },
        leadNotes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              midi: { type: Type.INTEGER },
              beats: { type: Type.NUMBER },
            },
            required: ['midi', 'beats'],
          },
        },
        bassNotes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              midi: { type: Type.INTEGER },
              beats: { type: Type.NUMBER },
            },
            required: ['midi', 'beats'],
          },
        },
      },
      required: ['title', 'bpm', 'musicalKey', 'lyrics', 'chordProgression', 'arrangementNotes', 'masteringTips', 'leadNotes', 'bassNotes'],
    },
  });

  const parsed = safeParseJson<{
    title: string;
    bpm: number;
    musicalKey: string;
    lyrics: string;
    chordProgression: string[];
    arrangementNotes: string;
    masteringTips: string;
    leadNotes: { midi: number; beats: number }[];
    bassNotes: { midi: number; beats: number }[];
  }>(response.text, {
    title: 'Mélodie NIONSO',
    bpm: 108,
    musicalKey: 'Do Majeur',
    lyrics: '(Instrumental)',
    chordProgression: ['C', 'G', 'Am', 'F'],
    arrangementNotes: 'Guitare rythmique douce, basse ronde et synthé chaud.',
    masteringTips: 'Normalisation à -14 LUFS pour streaming mobile.',
    leadNotes: [
      { midi: 64, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 72, beats: 2 },
      { midi: 71, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 69, beats: 2 },
    ],
    bassNotes: [
      { midi: 48, beats: 2 },
      { midi: 43, beats: 2 },
      { midi: 45, beats: 2 },
      { midi: 41, beats: 2 },
    ],
  });

  const leadSeq: MusicNoteEvent[] = (Array.isArray(parsed.leadNotes) ? parsed.leadNotes : []).map((n) => ({
    midi: Number(n.midi) || 64,
    beats: Number(n.beats) || 1,
    track: 'lead',
  }));
  const bassSeq: MusicNoteEvent[] = (Array.isArray(parsed.bassNotes) ? parsed.bassNotes : []).map((n) => ({
    midi: Number(n.midi) || 45,
    beats: Number(n.beats) || 2,
    track: 'bass',
  }));

  const wav = buildSynthesizedMusicWavDataUrl(parsed.bpm, leadSeq, bassSeq);

  return {
    title: parsed.title || 'Composition NIONSO',
    style: params.style,
    bpm: Math.max(60, Math.min(180, Number(parsed.bpm) || 108)),
    musicalKey: parsed.musicalKey || 'C Major',
    lyrics: parsed.lyrics || '',
    chordProgression: Array.isArray(parsed.chordProgression) ? parsed.chordProgression : ['C', 'G', 'Am', 'F'],
    arrangementNotes: parsed.arrangementNotes || '',
    masteringTips: parsed.masteringTips || '',
    audioDataUrl: wav.dataUrl,
    durationSec: wav.durationSec,
    model: response.modelUsed,
    provider: 'google',
  };
}

// ==================== 3. 3D STUDIO (PARAMETRIC WEBGL SCENE + OBJ EXPORT) ====================
export interface Primitive3DObject {
  name: string;
  shape: 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'dodecahedron';
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  colorHex: string;
  roughness: number;
  metalness: number;
}

export interface ThreeDStudioResult {
  sceneTitle: string;
  description: string;
  backgroundHex: string;
  objects: Primitive3DObject[];
  textureNotes: string;
  modelingTips: string;
  model: string;
  provider: string;
}

export async function run3DStudio(params: {
  apiKey?: string;
  category: 'product' | 'architecture' | 'character' | 'logo_badge';
  prompt: string;
  projectMemory?: string;
  userLang: string;
}): Promise<ThreeDStudioResult> {
  const ai = getGeminiClient(params.apiKey);

  const sys = [
    'Tu es NIONSO 3D Studio (Himara Group), modeleur 3D et directeur technique WebGL/Three.js.',
    `Catégorie : ${params.category}.`,
    langDirective(params.userLang),
    'Compose une scène 3D cohérente assemblée à partir de 4 à 14 primitives géométriques ("box", "sphere", "cylinder", "cone", "torus", "dodecahedron") bien proportionnées, alignées autour de l’origine (coordonnées entre -3 et +3, échelle entre 0.1 et 3.5), avec couleurs PBR réalistes, rugosité et métalness (0 à 1).',
    'Format JSON exact : {"sceneTitle":"...","description":"...","backgroundHex":"#181410","textureNotes":"...","modelingTips":"...","objects":[{"name":"...","shape":"cylinder","posX":0,"posY":0,"posZ":0,"rotX":0,"rotY":0,"rotZ":0,"scaleX":1,"scaleY":1,"scaleZ":1,"colorHex":"#F2B705","roughness":0.4,"metalness":0.6}]}.',
    params.projectMemory ? wrapUntrustedContext('project_memory', params.projectMemory) : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateResilient(ai, {
    contents: `Modélise en 3D l’objet ou la scène suivante : ${params.prompt}`,
    systemInstruction: sys,
    useXHigh: true,
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        sceneTitle: { type: Type.STRING },
        description: { type: Type.STRING },
        backgroundHex: { type: Type.STRING },
        textureNotes: { type: Type.STRING },
        modelingTips: { type: Type.STRING },
        objects: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              shape: { type: Type.STRING },
              posX: { type: Type.NUMBER },
              posY: { type: Type.NUMBER },
              posZ: { type: Type.NUMBER },
              rotX: { type: Type.NUMBER },
              rotY: { type: Type.NUMBER },
              rotZ: { type: Type.NUMBER },
              scaleX: { type: Type.NUMBER },
              scaleY: { type: Type.NUMBER },
              scaleZ: { type: Type.NUMBER },
              colorHex: { type: Type.STRING },
              roughness: { type: Type.NUMBER },
              metalness: { type: Type.NUMBER },
            },
            required: ['name', 'shape', 'posX', 'posY', 'posZ', 'rotX', 'rotY', 'rotZ', 'scaleX', 'scaleY', 'scaleZ', 'colorHex', 'roughness', 'metalness'],
          },
        },
      },
      required: ['sceneTitle', 'description', 'backgroundHex', 'textureNotes', 'modelingTips', 'objects'],
    },
  });

  const parsed = safeParseJson<{
    sceneTitle: string;
    description: string;
    backgroundHex: string;
    textureNotes: string;
    modelingTips: string;
    objects: {
      name: string;
      shape: string;
      posX: number;
      posY: number;
      posZ: number;
      rotX: number;
      rotY: number;
      rotZ: number;
      scaleX: number;
      scaleY: number;
      scaleZ: number;
      colorHex: string;
      roughness: number;
      metalness: number;
    }[];
  }>(response.text, {
    sceneTitle: 'Objet 3D NIONSO',
    description: 'Modèle 3D paramétrique prêt pour inspection.',
    backgroundHex: '#181410',
    textureNotes: 'Finition satinée or et bois d’ébène.',
    modelingTips: 'Exportable en .OBJ et JSON Three.js.',
    objects: [
      {
        name: 'Socle',
        shape: 'cylinder',
        posX: 0,
        posY: -0.7,
        posZ: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        scaleX: 1.4,
        scaleY: 0.25,
        scaleZ: 1.4,
        colorHex: '#3B2A1A',
        roughness: 0.5,
        metalness: 0.2,
      },
      {
        name: 'Couronne',
        shape: 'torus',
        posX: 0,
        posY: 0.3,
        posZ: 0,
        rotX: 0.4,
        rotY: 0,
        rotZ: 0,
        scaleX: 0.9,
        scaleY: 0.9,
        scaleZ: 0.9,
        colorHex: '#F2B705',
        roughness: 0.25,
        metalness: 0.85,
      },
    ],
  });

  const validShapes = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'dodecahedron'] as const;
  let objects: Primitive3DObject[] = (Array.isArray(parsed.objects) ? parsed.objects : []).slice(0, 18).map((o, idx) => ({
    name: o.name || `Piece_${idx + 1}`,
    shape: (validShapes.includes(o.shape as typeof validShapes[number]) ? o.shape : 'box') as Primitive3DObject['shape'],
    position: [Number(o.posX) || 0, Number(o.posY) || 0, Number(o.posZ) || 0],
    rotation: [Number(o.rotX) || 0, Number(o.rotY) || 0, Number(o.rotZ) || 0],
    scale: [
      Math.max(0.08, Math.min(4, Math.abs(Number(o.scaleX) || 1))),
      Math.max(0.08, Math.min(4, Math.abs(Number(o.scaleY) || 1))),
      Math.max(0.08, Math.min(4, Math.abs(Number(o.scaleZ) || 1))),
    ],
    colorHex: /^#[0-9a-fA-F]{6}$/.test(o.colorHex || '') ? o.colorHex : '#F2B705',
    roughness: Math.max(0.05, Math.min(1, Number(o.roughness) || 0.4)),
    metalness: Math.max(0, Math.min(1, Number(o.metalness) || 0.3)),
  }));

  if (objects.length === 0) {
    objects = [
      { name: 'Socle', shape: 'cylinder', position: [0, -0.7, 0], rotation: [0, 0, 0], scale: [1.4, 0.25, 1.4], colorHex: '#3B2A1A', roughness: 0.5, metalness: 0.2 },
      { name: 'Couronne', shape: 'torus', position: [0, 0.3, 0], rotation: [0.4, 0, 0], scale: [0.9, 0.9, 0.9], colorHex: '#F2B705', roughness: 0.25, metalness: 0.85 },
    ];
  }

  return {
    sceneTitle: parsed.sceneTitle || 'Scène 3D NIONSO',
    description: parsed.description || '',
    backgroundHex: /^#[0-9a-fA-F]{6}$/.test(parsed.backgroundHex || '') ? parsed.backgroundHex : '#181410',
    objects,
    textureNotes: parsed.textureNotes || '',
    modelingTips: parsed.modelingTips || '',
    model: response.modelUsed,
    provider: 'google',
  };
}

// ==================== 4. TEMPLATES STUDIO CUSTOMIZER ====================
export async function runTemplateCustomize(params: {
  apiKey?: string;
  templateTitle: string;
  filledPrompt: string;
  userLang: string;
}): Promise<{ content: string; model: string }> {
  const ai = getGeminiClient(params.apiKey);
  const res = await generateResilient(ai, {
    contents: `Modèle sélectionné : "${params.templateTitle}".\nConsigne personnalisée :\n${wrapUntrustedContext('template_prompt', params.filledPrompt)}`,
    systemInstruction: `Tu es NIONSO Templates Studio (Himara Group). ${langDirective(params.userLang)} Produis un livrable complet, structuré, immédiatement exploitable par l'utilisateur.`,
    useXHigh: true,
  });
  return { content: res.text, model: res.modelUsed };
}
