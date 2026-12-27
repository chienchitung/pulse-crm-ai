import React from 'react';

const BARS = 72; // enough for the widest field; the rest is cut off
/** Uneven like a voice, but the same every time. */
const heightOf = (i: number) => 0.35 + 0.65 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6));

/** Shows that the microphone is on: small ripples while it waits, a full wave while words arrive. */
export const SpeechWave: React.FC<{ speaking: boolean; className?: string }> = ({ speaking, className = '' }) => (
  <span aria-hidden="true" className={`speech-wave ${speaking ? 'is-speaking' : ''} ${className}`}>
    {Array.from({ length: BARS }, (_, i) => <i key={i} style={{ '--peak': heightOf(i), animationDelay: `${-((i * 137) % 900)}ms` } as React.CSSProperties} />)}
  </span>
);
