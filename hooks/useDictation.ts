import React, { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../localization';

// Minimal typing for the Web Speech API (not in the standard TS DOM lib).
type SpeechRecognitionLike = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null; onspeechstart?: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
const recognitionClass = (): (new () => SpeechRecognitionLike) | null =>
  (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;

/** Adds what was said to what is already there, with a space only between Latin words. */
export const joinSpeech = (text: string, said: string) => {
  const next = said.trimStart();
  return /[\w.,!?;:]$/.test(text) && /^\w/.test(next) ? `${text} ${next}` : text + next;
};

type Heard = { isFinal: boolean; 0: { transcript: string; confidence?: number } };

/**
 * Splits everything heard since the microphone was switched on into what is settled and what may still change.
 * Chrome on Android reports each guess as a further "final" result with confidence 0, repeating the sentence
 * from its start; only the latest of those counts.
 */
export const readSpeech = (results: ArrayLike<Heard>): { settled: string; guess: string } => {
  const parts: { text: string; settled: boolean; repeats: boolean }[] = [];
  for (const r of Array.from(results)) {
    const text = r[0].transcript;
    const last = parts.at(-1);
    if (last?.repeats && text.trim().startsWith(last.text.trim().slice(0, Math.ceil(last.text.trim().length / 2)))) parts.pop();
    const repeats = r.isFinal && r[0].confidence === 0;
    parts.push({ text, settled: r.isFinal && !repeats, repeats });
  }
  const open = parts.findIndex(p => !p.settled);
  const join = (list: typeof parts) => list.reduce((all, p) => joinSpeech(all, p.text), '');
  return open < 0 ? { settled: join(parts), guess: '' } : { settled: join(parts.slice(0, open)), guess: join(parts.slice(open)) };
};

/** Without new words for this long, the speaker has paused. */
const QUIET_AFTER_MS = 1200;
/** iPhones sometimes never say that listening has ended. */
const END_TIMEOUT_MS = 2000;

/** The microphone can serve one field at a time. */
let stopOther: (() => void) | null = null;

/** Types what the user says into a text field, through the browser's own speech recognition. */
export const useDictation = (setText: React.Dispatch<React.SetStateAction<string>>, language: 'en' | 'zh') => {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What is being said right now, before the browser is sure of it. */
  const [heard, setHeard] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const quietTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const finish = useRef<() => void>(() => {});
  const endTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = useRef<SpeechRecognitionLike | null>(null);

  /** Stops at once and drops what is still being recognised, e.g. because the text was sent. */
  const cancel = useCallback(() => {
    const rec = current.current;
    current.current = null;
    clearTimeout(endTimer.current);
    clearTimeout(quietTimer.current);
    setListening(false);
    setSpeaking(false);
    setHeard('');
    if (rec) { rec.onresult = rec.onend = rec.onerror = rec.onspeechstart = null; rec.abort(); }
  }, []);
  useEffect(() => cancel, [cancel]);

  const toggle = () => {
    if (listening) {
      current.current?.stop(); // the last words still arrive
      clearTimeout(endTimer.current);
      endTimer.current = setTimeout(() => finish.current(), END_TIMEOUT_MS);
      return;
    }
    setError(null);
    const Recognition = recognitionClass();
    if (!Recognition) return setError(t('dictation.unsupported', language));
    stopOther?.();
    const rec = new Recognition();
    rec.lang = language === 'zh' ? 'zh-TW' : 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    let added = '';
    let guess = '';
    const voice = () => {
      setSpeaking(true);
      clearTimeout(quietTimer.current);
      quietTimer.current = setTimeout(() => setSpeaking(false), QUIET_AFTER_MS);
    };
    rec.onspeechstart = voice;
    rec.onresult = e => {
      voice();
      const speech = readSpeech(e.results);
      const more = speech.settled.slice(added.length);
      added = speech.settled;
      guess = speech.guess;
      setHeard(guess);
      if (more) setText(text => joinSpeech(text, more));
    };
    finish.current = () => {
      if (current.current !== rec) return;
      // Some browsers end without settling the last words.
      if (guess) { const rest = guess; setText(text => joinSpeech(text, rest)); }
      cancel();
    };
    rec.onend = () => finish.current();
    rec.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      setError(t(e.error === 'not-allowed' || e.error === 'audio-capture' ? 'dictation.noMicrophone' : 'dictation.failed', language));
    };
    try { rec.start(); } catch { return setError(t('dictation.failed', language)); }
    current.current = rec;
    stopOther = cancel;
    setListening(true);
  };

  return { listening, speaking, heard, error, toggle, cancel };
};
