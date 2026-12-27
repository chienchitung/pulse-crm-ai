import React, { useRef, useState } from 'react';
import { t } from '../localization';

const STEP = 24;
const PANELS = {
  /** `usual` is only what a screen reader hears until a width is chosen; the page sets the real one. */
  list: { key: 'aicms.listWidth.v1', min: 272, max: 560, usual: 336, label: 'listWidth', edge: 'right' },
  assistant: { key: 'aicms.assistantWidth.v1', min: 320, max: 720, usual: 400, label: 'assistantWidth', edge: 'left' },
} as const;
type Panel = keyof typeof PANELS;

/** Width of a panel chosen on this device, or null for the usual one. */
export const usePanelWidth = (panel: Panel) => {
  const { key, min, max } = PANELS[panel];
  const [width, setWidth] = useState<number | null>(() => {
    try { const n = Number(localStorage.getItem(key)); return n >= min && n <= max ? n : null; } catch { return null; }
  });
  const save = (next: number | null) => {
    setWidth(next);
    try { if (next) localStorage.setItem(key, String(next)); else localStorage.removeItem(key); } catch { /* storage unavailable */ }
  };
  return [width, save] as const;
};

/** The line at a panel's edge: drag it, use the arrow keys, or double-click for the usual width. */
export const PanelResizer: React.FC<{ panel: Panel; width: number | null; onChange: (width: number | null) => void; language: 'en' | 'zh' }> = ({ panel, width, onChange, language }) => {
  const { min, max, usual, label, edge } = PANELS[panel];
  const grows = edge === 'right' ? 1 : -1; // moving right makes the panel wider, or narrower
  const line = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  /** What is on screen: a narrow window can show less than what was chosen. */
  const shown = () => line.current?.parentElement?.offsetWidth ?? min;
  const set = (next: number) => onChange(Math.round(Math.min(max, Math.max(min, next))));
  const stop = () => { drag.current = null; setDragging(false); };
  return (
    <div
      ref={line}
      role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={t(label, language)} title={t('panelWidthHint', language)}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={width ?? usual}
      onPointerDown={e => {
        if (e.button) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width: shown() };
        setDragging(true);
      }}
      onPointerMove={e => { if (drag.current) set(drag.current.width + grows * (e.clientX - drag.current.x)); }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onDoubleClick={() => onChange(null)}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        set(shown() + grows * (e.key === 'ArrowRight' ? STEP : -STEP));
      }}
      className={`group absolute inset-y-0 w-[13px] z-10 cursor-col-resize touch-none ${edge === 'right' ? 'hidden lg:flex justify-center -right-[7px]' : 'hidden sm:flex -left-[2px]'}`}
    >
      <span className={`w-[3px] h-full transition-colors ${dragging ? 'bg-primary' : 'group-hover:bg-primary/40'}`} />
    </div>
  );
};
