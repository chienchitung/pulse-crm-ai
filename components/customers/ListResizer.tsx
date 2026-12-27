import React, { useRef, useState } from 'react';
import { t } from '../../localization';

const KEY = 'aicms.listWidth.v1';
const MIN = 272;
const MAX = 560;
const STEP = 24;

const read = () => {
  try { const n = Number(localStorage.getItem(KEY)); return n >= MIN && n <= MAX ? n : null; } catch { return null; }
};

/** Width of the customer list chosen on this device, or null for the usual one. */
export const useListWidth = () => {
  const [width, setWidth] = useState<number | null>(read);
  const save = (next: number | null) => {
    setWidth(next);
    try { if (next) localStorage.setItem(KEY, String(next)); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  };
  return [width, save] as const;
};

/** The line right of the customer list: drag it, use the arrow keys, or double-click for the usual width. */
export const ListResizer: React.FC<{ width: number | null; onChange: (width: number | null) => void; language: 'en' | 'zh' }> = ({ width, onChange, language }) => {
  const line = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  /** What is on screen: a narrow window can show less than what was chosen. */
  const shown = () => line.current?.parentElement?.offsetWidth ?? MIN;
  const set = (next: number) => onChange(Math.round(Math.min(MAX, Math.max(MIN, next))));
  const stop = () => { drag.current = null; setDragging(false); };
  return (
    <div
      ref={line}
      role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={t('listWidth', language)} title={t('listWidthHint', language)}
      aria-valuemin={MIN} aria-valuemax={MAX} aria-valuenow={width ?? 336}
      onPointerDown={e => {
        if (e.button) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width: shown() };
        setDragging(true);
      }}
      onPointerMove={e => { if (drag.current) set(drag.current.width + e.clientX - drag.current.x); }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onDoubleClick={() => onChange(null)}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        set(shown() + (e.key === 'ArrowRight' ? STEP : -STEP));
      }}
      className="group hidden lg:flex justify-center absolute inset-y-0 -right-[7px] w-[13px] z-10 cursor-col-resize touch-none"
    >
      <span className={`w-[3px] h-full transition-colors ${dragging ? 'bg-primary' : 'group-hover:bg-primary/40'}`} />
    </div>
  );
};
