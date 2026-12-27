import React, { useEffect, useRef } from 'react';

const BAR = 3;
const STEP = 6; // from one bar to the next
const SPEED = 66; // px a second, from right to left
const LEAST = 0.05; // the least a bar shows, so that the line is there in silence too

/**
 * How loud the microphone is, from 0 to 1. Only where the browser can listen twice at once: on phones and in
 * Safari a second listener would take the microphone away from the speech recognition. Nothing is recorded.
 */
const openMeter = async (): Promise<{ level: () => number; close: () => void } | null> => {
  if ((navigator as { userAgentData?: { mobile: boolean } }).userAgentData?.mobile !== false || !navigator.mediaDevices) return null;
  try {
    // The recognition asks for the microphone. This never asks a second time.
    if ((await navigator.permissions.query({ name: 'microphone' as PermissionName })).state !== 'granted') return null;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    return {
      level: () => {
        analyser.getFloatTimeDomainData(samples);
        const loudness = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
        return Math.min(1, Math.max(0, loudness - 0.006) * 9) ** 0.6;
      },
      close: () => { stream.getTracks().forEach(track => track.stop()); void audio.close(); },
    };
  } catch { return null; }
};

/**
 * Shows that the microphone is on: a line that keeps moving, with bars that rise with the voice. Where the
 * volume cannot be read, they rise while words arrive.
 */
export const SpeechWave: React.FC<{ speaking: boolean; className?: string }> = ({ speaking, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isSpeaking = useRef(speaking);
  isSpeaking.current = speaking;
  const still = useRef<(() => void) | null>(null);
  useEffect(() => still.current?.(), [speaking]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const pen = canvas.getContext('2d')!;
    const color = getComputedStyle(canvas).color;
    const bars: number[] = []; // the newest first
    let shift = 0;
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, width, height);
      pen.strokeStyle = color;
      pen.lineWidth = BAR;
      pen.lineCap = 'round';
      for (let i = 0, x = width - BAR - shift; x > -BAR; i++, x -= STEP) {
        const tall = Math.max(BAR, (bars[i] ?? LEAST) * height);
        pen.beginPath();
        pen.moveTo(x + BAR / 2, (height - tall + BAR) / 2);
        pen.lineTo(x + BAR / 2, (height + tall - BAR) / 2 + 0.01); // a dot needs some length to be drawn
        pen.stroke();
      }
    };

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      still.current = () => {
        for (let i = 0; i < 200; i++) bars[i] = isSpeaking.current ? 0.3 + 0.6 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) : LEAST;
        draw();
      };
      still.current();
      return () => { still.current = null; };
    }

    let meter: Awaited<ReturnType<typeof openMeter>> = null;
    let closed = false;
    void openMeter().then(opened => { if (closed) opened?.close(); else meter = opened; });
    let frame = 0;
    let before = performance.now();
    let voice = 0; // eases in and out, so that nothing jumps
    let syllable = 0.6;
    const tick = (now: number) => {
      const seconds = Math.min((now - before) / 1000, 0.1);
      before = now;
      const goal = meter ? meter.level() : isSpeaking.current ? syllable : 0;
      voice += (goal - voice) * (1 - Math.exp(-seconds * (goal > voice ? 28 : meter ? 14 : 28)));
      shift += seconds * SPEED;
      while (shift >= STEP) {
        shift -= STEP;
        bars.unshift(LEAST);
        bars.length = Math.min(bars.length, 400);
        syllable = 0.12 + 0.88 * Math.random();
      }
      bars[0] = Math.max(bars[0] ?? LEAST, voice); // the newest bar grows while it comes in
      draw();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { closed = true; cancelAnimationFrame(frame); meter?.close(); };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={`speech-wave ${speaking ? 'is-speaking' : ''} ${className}`} />;
};
