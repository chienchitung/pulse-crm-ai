import React, { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../localization';

// Minimal typing for the Web Speech API (not in the standard TS DOM lib).
type SpeechRecognitionLike = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
const recognitionClass = (): (new () => SpeechRecognitionLike) | null =>
  (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;

/** Adds what was said to what is already there, with a space only between Latin words. */
export const joinSpeech = (text: string, said: string) => {
  const next = said.trimStart();
  return /[\w.,!?;:]$/.test(text) && /^\w/.test(next) ? `${text} ${next}` : text + next;
};

/** The microphone can serve one field at a time. */
let stopOther: (() => void) | null = null;

/** Types what the user says into a text field, through the browser's own speech recognition. */
export const useDictation = (setText: React.Dispatch<React.SetStateAction<string>>, language: 'en' | 'zh') => {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<SpeechRecognitionLike | null>(null);

  /** Stops at once and drops what is still being recognised, e.g. because the text was sent. */
  const cancel = useCallback(() => {
    const rec = current.current;
    current.current = null;
    setListening(false);
    if (rec) { rec.onresult = rec.onend = rec.onerror = null; rec.abort(); }
  }, []);
  useEffect(() => cancel, [cancel]);

  const toggle = () => {
    if (listening) return current.current?.stop(); // the last words still arrive
    setError(null);
    const Recognition = recognitionClass();
    if (!Recognition) return setError(t('dictation.unsupported', language));
    stopOther?.();
    const rec = new Recognition();
    rec.lang = language === 'zh' ? 'zh-TW' : 'en-US';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = e => {
      let said = '';
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) said += e.results[i][0].transcript;
      if (said) setText(text => joinSpeech(text, said));
    };
    rec.onend = () => { if (current.current === rec) { current.current = null; setListening(false); } };
    rec.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      setError(t(e.error === 'not-allowed' || e.error === 'audio-capture' ? 'dictation.noMicrophone' : 'dictation.failed', language));
    };
    try { rec.start(); } catch { return setError(t('dictation.failed', language)); }
    current.current = rec;
    stopOther = cancel;
    setListening(true);
  };

  return { listening, error, toggle, cancel };
};
