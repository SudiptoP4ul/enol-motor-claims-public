import { useCallback, useEffect, useRef, useState } from "react";
import { apiPostForBlob } from "../../lib/api";

const MAX_SECONDS = 45;

// Jarvis always speaks with a female voice. The Groq voice is female; when the browser's own voice
// is used instead, pick a female one (British first), not the system default (often male, e.g. "Daniel").
const FEMALE_VOICE_NAMES = [
  "Google UK English Female", "Microsoft Libby", "Microsoft Sonia", "Microsoft Hazel", "Microsoft Susan",
  "Serena", "Kate", "Stephanie", "Martha", "Shelley", "Flo", "Sandy",
  "Samantha", "Karen", "Moira", "Fiona", "Tessa", "Victoria", "Allison", "Ava", "Susan", "Zoe",
  "Microsoft Aria", "Microsoft Jenny", "Microsoft Zira", "Google US English",
];
let femaleVoice: SpeechSynthesisVoice | null = null;

function chooseFemaleVoice(): void {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const british = english.filter((v) => v.lang.toLowerCase() === "en-gb");
  const byName = (list: SpeechSynthesisVoice[]) =>
    FEMALE_VOICE_NAMES.map((name) => list.find((v) => v.name.startsWith(name))).find(Boolean);
  femaleVoice = byName(british) ?? byName(english) ?? english.find((v) => /female|woman/i.test(v.name)) ?? null;
}
if (typeof window !== "undefined" && window.speechSynthesis) {
  chooseFemaleVoice();
  window.speechSynthesis.addEventListener?.("voiceschanged", chooseFemaleVoice); // voices load a moment later
}

/** The best recording format this browser supports (Safari records MP4, others WebM/Ogg). */
function recordingType(): string | undefined {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
}

/**
 * iPhone audio routing (Safari's Audio Session API). While the microphone is on, iOS
 * uses "phone call" audio and plays sound through the quiet earpiece; switching back
 * to "playback" sends replies to the loudspeaker. Other browsers ignore this.
 */
function audioSession(type: "play-and-record" | "playback") {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = type;
}

const LEVEL_BARS = 24; // how many recent loudness readings the meter shows

/** Records a spoken question from the microphone. Nothing is recorded until start() is called. */
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const finished = useRef<((audio: Blob | null) => void) | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // Live loudness (0..1) for the voice meter, newest last.
  const [levels, setLevels] = useState<number[]>(() => new Array(LEVEL_BARS).fill(0));
  const meter = useRef<{ context: AudioContext; frame: number } | null>(null);

  const release = useCallback(() => {
    window.clearInterval(timer.current);
    recorder.current?.stream.getTracks().forEach((track) => track.stop()); // turns the microphone off
    recorder.current = null;
    if (meter.current) {
      cancelAnimationFrame(meter.current.frame);
      meter.current.context.close().catch(() => {});
      meter.current = null;
    }
    setLevels(new Array(LEVEL_BARS).fill(0));
    audioSession("playback"); // back to the loudspeaker for the reply
    setRecording(false);
  }, []);

  /** Measures the microphone's loudness about 20 times a second for the meter. */
  const watchLevel = (context: AudioContext, stream: MediaStream) => {
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser); // listen only, never to the speaker
    const samples = new Uint8Array(analyser.fftSize);
    let last = 0;
    const tick = (now: number) => {
      if (!meter.current) return;
      if (now - last > 50) {
        last = now;
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const s of samples) sum += ((s - 128) / 128) ** 2;
        const loudness = Math.min(1, Math.sqrt(sum / samples.length) * 4); // speech sits around 0.2-0.8
        setLevels((old) => [...old.slice(1), loudness]);
      }
      meter.current.frame = requestAnimationFrame(tick);
    };
    meter.current!.frame = requestAnimationFrame(tick);
  };

  /** Starts recording; resolves with the audio when stop() is called (or null if cancelled). */
  const start = useCallback(async (): Promise<Blob | null> => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser can't record audio. Please type your question.");
      return null;
    }
    // Created now, while still inside the tap, so iPhones allow it.
    const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const context = AudioContextClass ? new AudioContextClass() : null;
    audioSession("play-and-record");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      context?.close().catch(() => {});
      audioSession("playback");
      setError("Microphone access was blocked. Allow it in the browser's address bar, or type your question.");
      return null;
    }
    if (context) {
      meter.current = { context, frame: 0 };
      context.resume().catch(() => {});
      watchLevel(context, stream);
    }
    const type = recordingType();
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    chunks.current = [];
    rec.ondataavailable = (event) => event.data.size && chunks.current.push(event.data);
    rec.onstop = () => {
      const audio = chunks.current.length ? new Blob(chunks.current, { type: rec.mimeType }) : null;
      release();
      finished.current?.(audio);
    };
    recorder.current = rec;
    rec.start();
    setRecording(true);
    setSeconds(0);
    const startedAt = Date.now();
    timer.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_SECONDS) rec.stop();
    }, 250);
    return new Promise((resolve) => (finished.current = resolve));
  }, [release]);

  const stop = useCallback(() => recorder.current?.state === "recording" && recorder.current.stop(), []);
  const cancel = useCallback(() => {
    chunks.current = [];
    stop();
  }, [stop]);

  useEffect(() => () => cancel(), [cancel]); // never leave the microphone on
  return { recording, seconds, levels, error, start, stop, cancel };
}

/** Reads replies aloud: the natural Groq voice, or the browser's own voice if that's unavailable. */
/** A split second of silence, played during a tap to "unlock" audio (see unlock below). */
let silence: string | null = null;
function silentWav(): string {
  if (silence) return silence;
  const samples = 800; // 0.1 s at 8 kHz, 8-bit mono
  const view = new DataView(new ArrayBuffer(44 + samples));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + samples, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, "data"); view.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) view.setUint8(44 + i, 128);
  silence = URL.createObjectURL(new Blob([view], { type: "audio/wav" }));
  return silence;
}

/**
 * Reads replies aloud: Groq's female voice, or the browser's own if that fails.
 * iPhones only play sound started by a tap, and a reply arrives seconds later,
 * so call unlock() during the tap: it primes one reusable player (and the
 * browser voice) that may then speak later.
 */
export function useSpeaker() {
  const [speaking, setSpeaking] = useState(false);
  const player = useRef<HTMLAudioElement | null>(null);
  const clip = useRef<string | null>(null); // the current reply's audio

  const getPlayer = () => (player.current ??= new Audio());

  const stop = useCallback(() => {
    player.current?.pause();
    if (clip.current) URL.revokeObjectURL(clip.current);
    clip.current = null;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }, []);

  const unlock = useCallback(() => {
    const audio = getPlayer();
    audio.onended = audio.onerror = null;
    audio.src = silentWav();
    audio.play().catch(() => {});
    if (window.speechSynthesis) {
      const quiet = new SpeechSynthesisUtterance("ok");
      quiet.volume = 0;
      window.speechSynthesis.speak(quiet);
    }
  }, []);

  const browserVoice = useCallback((text: string) => {
    if (!window.speechSynthesis) return setSpeaking(false);
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    if (!femaleVoice) chooseFemaleVoice();
    if (femaleVoice) utterance.voice = femaleVoice;
    utterance.lang = femaleVoice?.lang ?? "en-GB";
    utterance.onend = utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }, []);

  const speak = useCallback(async (text: string) => {
    stop();
    if (!text.trim()) return;
    setSpeaking(true);
    try {
      const wav = await apiPostForBlob("/api/handler/jarvis/speak", { text: text.slice(0, 400) });
      audioSession("playback");
      const audio = getPlayer();
      clip.current = URL.createObjectURL(wav);
      audio.src = clip.current;
      let started = false;
      audio.onplaying = () => (started = true);
      audio.onended = () => stop();
      audio.onerror = () => browserVoice(text); // broken audio: use the browser voice
      await audio.play();
      // Some phones accept play() but never actually start: fall back after 5 seconds.
      window.setTimeout(() => {
        if (!started && clip.current === audio.src) {
          audio.pause();
          browserVoice(text);
        }
      }, 5000);
    } catch {
      browserVoice(text); // daily limit reached, offline, or playback blocked
    }
  }, [browserVoice, stop]);

  useEffect(() => stop, [stop]);
  return { speaking, speak, stop, unlock };
}
