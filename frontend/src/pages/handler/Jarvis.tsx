import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { apiFetch, type JarvisAnswer, type VoiceAnswer } from "../../lib/api";
import { useBackToClose } from "../../lib/backStack";
import { useRecorder, useSpeaker } from "./useVoice";

interface Message {
  role: "you" | "jarvis";
  text: string;
  spoken?: string | null;
  claimIds?: string[];
  interpretedAs?: string | null;
  byVoice?: boolean;
}

const SUGGESTIONS = [
  "Where do most incidents happen?",
  "Show high-value claims involving Admiral",
  "Which suggestions are uncertain?",
  "Open injury claims by insurer",
];

/** Floating assistant for handlers: ask about the claims by typing or by voice. */
export function Jarvis({ onOpenClaim }: { onOpenClaim: (claimId: string) => void }) {
  const [open, setOpen] = useState(false);
  useBackToClose(open, () => setOpen(false));
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const recorder = useRecorder();
  const speaker = useSpeaker();

  // The last few messages go along too, so follow-ups like "which of those…" make sense.
  const history = () => messages.slice(-6).map((m) => ({ role: m.role === "you" ? "handler" : "jarvis", text: m.text.slice(0, 2500) }));
  const addAnswer = (answer: JarvisAnswer, byVoice = false) =>
    setMessages((m) => [...m, { role: "jarvis", text: answer.answer, spoken: answer.spoken, claimIds: answer.claim_ids, interpretedAs: answer.interpreted_as, byVoice }]);

  const ask = useMutation({
    mutationFn: (q: string) => apiFetch<JarvisAnswer>("/api/handler/jarvis", { method: "POST", body: { question: q, history: history() } }),
    onSuccess: (answer) => addAnswer(answer), // typed question: text reply only
    onError: (error) => setMessages((m) => [...m, { role: "jarvis", text: error.message }]),
  });

  const askByVoice = useMutation({
    mutationFn: (audio: Blob) => {
      const body = new FormData();
      body.append("audio", audio, "question");
      body.append("history", JSON.stringify(history()));
      return apiFetch<VoiceAnswer>("/api/handler/jarvis/voice", { method: "POST", body });
    },
    onSuccess: ({ transcript, answer }) => {
      setMessages((m) => [...m, { role: "you", text: transcript, byVoice: true }]);
      addAnswer(answer, true);
      speaker.speak(answer.spoken || answer.answer); // spoken question: always a spoken reply
    },
    onError: (error) => {
      setMessages((m) => [...m, { role: "jarvis", text: error.message, byVoice: true }]);
      speaker.speak(error.message);
    },
  });

  const busy = ask.isPending || askByVoice.isPending;
  useEffect(() => {
    // Braces matter: newer browsers return a Promise from smooth scrolling, and an effect
    // that returns anything but a clean-up function crashes the page.
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy, recorder.recording]);

  // Closing the panel stops any recording or speech.
  useEffect(() => {
    if (!open) {
      recorder.cancel();
      speaker.stop();
    }
  }, [open, recorder, speaker]);

  const send = (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    speaker.stop();
    setMessages((m) => [...m, { role: "you", text: q }]);
    setQuestion("");
    ask.mutate(q);
  };

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    send(question);
  };

  // Tap once to start listening, tap again to send. Escape cancels.
  // Each tap also unlocks audio, so the reply can be spoken when it arrives (iPhone rule).
  const toggleMic = async () => {
    speaker.unlock();
    if (recorder.recording) return recorder.stop();
    if (busy) return;
    speaker.stop();
    const audio = await recorder.start();
    if (audio && audio.size > 1000) askByVoice.mutate(audio);
  };

  useEffect(() => {
    if (!recorder.recording) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && recorder.cancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [recorder]);

  const status = askByVoice.isPending ? "Transcribing and thinking…"
    : ask.isPending ? "Thinking…"
    : speaker.speaking ? "Speaking…"
    : null;

  return (
    <>
      <button type="button" className={`jarvis-bubble${open ? " is-open" : ""}`} onClick={() => setOpen((v) => !v)}
        aria-expanded={open} aria-label={open ? "Close Jarvis" : "Ask Jarvis"} title="Jarvis">
        {open ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        ) : (
          <span className="jarvis-dots" aria-hidden="true"><i /><i /><i /></span>
        )}
      </button>

      {open && (
        <section className="jarvis-panel glass" aria-label="Jarvis assistant">
          <header className="jarvis-head">
            <SparkIcon />
            <div>
              <strong>Jarvis</strong>
              <small className="muted">Type or speak your question</small>
            </div>
            {speaker.speaking && (
              <button type="button" className="jarvis-icon-button" onClick={speaker.stop} aria-label="Stop speaking" title="Stop speaking">
                <StopIcon />
              </button>
            )}
          </header>

          <div className="jarvis-messages">
            {messages.length === 0 && (
              <div className="jarvis-suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className="chip" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`jarvis-msg jarvis-${m.role}`}>
                <p>
                  {m.byVoice && <MicIcon small />}
                  {m.text}
                </p>
                {m.interpretedAs && <small className="muted">Searched: {m.interpretedAs}</small>}
                {m.claimIds && m.claimIds.length > 0 && (
                  <div className="jarvis-claims">
                    {m.claimIds.slice(0, 12).map((id) => (
                      <button key={id} type="button" className="chip" onClick={() => onOpenClaim(id)}>
                        {id}
                      </button>
                    ))}
                  </div>
                )}
                {m.role === "jarvis" && m.byVoice && (
                  <button type="button" className="jarvis-play" onClick={() => { speaker.unlock(); speaker.speak(m.spoken || m.text); }} aria-label="Play this reply again" title="Play again">
                    <SpeakerIcon />
                  </button>
                )}
              </div>
            ))}
            {busy && <div className="jarvis-msg jarvis-jarvis"><p className="muted">{askByVoice.isPending ? "Listening back…" : "Thinking…"}</p></div>}
            <div ref={endRef} />
          </div>

          {recorder.recording ? (
            <div className="jarvis-listening" role="status" aria-label={`Listening, ${recorder.seconds} seconds. Tap the mic to send.`}>
              <span className="jarvis-dot" aria-hidden="true" />
              {/* Live voice meter: each bar is how loud you were a moment ago, newest on the right. */}
              <span className="voice-meter" aria-hidden="true">
                {recorder.levels.map((level, i) => (
                  <i key={i} style={{ transform: `scaleY(${Math.max(0.08, level)})` }} />
                ))}
              </span>
              <span className="jarvis-listening-time">{recorder.seconds}s · tap the mic to send</span>
            </div>
          ) : (status || recorder.error) && (
            <p className="jarvis-status" role="status">
              {recorder.error ?? status}
            </p>
          )}

          <form className="jarvis-input" onSubmit={onSubmit}>
            <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500}
              placeholder={recorder.recording ? "Listening…" : "Ask Jarvis"} aria-label="Your question" disabled={recorder.recording} />
            <button type="button" className={`jarvis-mic${recorder.recording ? " is-recording" : ""}`} onClick={toggleMic}
              disabled={busy && !recorder.recording} aria-pressed={recorder.recording}
              aria-label={recorder.recording ? "Stop and send" : "Ask by voice"} title={recorder.recording ? "Stop and send" : "Ask by voice"}>
              <MicIcon />
            </button>
            <button type="submit" className="btn btn-primary btn-small" disabled={!question.trim() || busy || recorder.recording}>
              Ask
            </button>
          </form>
        </section>
      )}
    </>
  );
}

function SparkIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
      <path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />
    </svg>
  );
}

function MicIcon({ small = false }: { small?: boolean }) {
  const size = small ? 13 : 18;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" className={small ? "jarvis-voice-mark" : undefined}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9v6h4l5 4V5L8 9z" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2.5" />
    </svg>
  );
}
