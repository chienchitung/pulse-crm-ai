import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Pause, Play } from 'lucide-react';
import { t } from '../../localization';

type Language = 'en' | 'zh';
/** `text` has one [[part]] the highlighter picks out. `row` is where that part ends up in the list. */
interface Slip { kind: string; head?: string; sub?: string; text: string; row: number; task: string; who: string; due: string; tone?: 'today' }

const SLIPS: Record<Language, Slip[]> = {
  zh: [
    { kind: '通話筆記', text: 'Sarah 想先買 20 個帳號，預算抓 18 萬，還要跟主管討論。[[下週三前寄報價單]]，順便附導入時程。', row: 2, task: '寄報價單', who: 'Sarah，好日子設計', due: '週三' },
    { kind: '郵件', head: 'Re: 試用問題', sub: 'James', text: '試用起來很順，但主管擔心搬資料會停機。[[今天下午能和工程師談談嗎？]]', row: 0, task: '約工程師開會', who: 'James，立晴電子', due: '今天', tone: 'today' },
    { kind: '合約', head: '第七條　合約期間', text: '本合約自簽署日起生效，[[至 1 月 15 日止]]，期滿前雙方得另議續約。', row: 3, task: '談車隊系統續約', who: 'Michael，順路物流', due: '1/15 到期' },
    { kind: '名片', head: 'Emily', sub: '採購經理，大樹家具', text: '展場聊過，對年約有興趣，[[明天打給她]]', row: 1, task: '打電話', who: 'Emily，大樹家具', due: '明天' },
  ],
  en: [
    { kind: 'Call notes', text: 'Sarah wants 20 seats to start, budget around $6k, has to check with her manager. [[Send the quote by Wednesday]] and add the rollout plan.', row: 2, task: 'Send the quote', who: 'Sarah Miller, Greenfield Design', due: 'Wed' },
    { kind: 'Email', head: 'Re: Trial question', sub: 'James Carter', text: 'The trial has gone well, but my manager worries about downtime. [[Can we talk to an engineer this afternoon?]]', row: 0, task: 'Set up a call with an engineer', who: 'James Carter, Summit Electronics', due: 'Today', tone: 'today' },
    { kind: 'Contract', head: '7. Term', text: 'This agreement takes effect on signing and [[ends on January 15]], before which the parties may agree on a renewal.', row: 3, task: 'Discuss the fleet system renewal', who: 'Michael Brown, Lakeside Logistics', due: 'Ends 1/15' },
    { kind: 'Business card', head: 'Emily Wilson', sub: 'Purchasing Manager, Oakwood Furniture', text: 'Met at the fair, interested in a yearly plan, [[call her tomorrow]]', row: 1, task: 'Call', who: 'Emily Wilson, Oakwood Furniture', due: 'Tomorrow' },
  ],
};

const READ_MS = 2400;
const FILE_MS = 1100;
const HOLD_MS = 5500;
/** Two steps for each slip: read it, then file what was found. */
const LAST = 8;

/** Slips from a messy desk are read one by one, and what needs doing moves into one list. Plays by itself, over and over. */
export const DeskScene: React.FC<{ language: Language; still: boolean }> = ({ language, still }) => {
  const slips = SLIPS[language];
  const [step, setStep] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const flyer = useRef<HTMLSpanElement>(null);
  const at = still ? LAST : step;
  const [paused, setPaused] = useState(false);
  const reading = Math.max(0, Math.ceil(at / 2) - 1);
  const trail = useRef<SVGPathElement>(null);

  useEffect(() => {
    if (still || paused) return;
    const timer = setTimeout(() => setStep(s => (s < LAST ? s + 1 : 0)), step === LAST ? HOLD_MS : step === 0 ? 1650 : step % 2 ? READ_MS : FILE_MS);
    return () => clearTimeout(timer);
  }, [still, step, paused]);

  // The highlighted words travel from the slip to their line in the list.
  useLayoutEffect(() => {
    if (still || step === 0 || step % 2) return;
    const slip = step / 2 - 1;
    const from = stage.current?.querySelector(`[data-slip="${slip}"] mark`)?.getClientRects()[0];
    const to = stage.current?.querySelector(`[data-row="${slips[slip].row}"]`)?.getBoundingClientRect();
    const base = stage.current?.getBoundingClientRect();
    if (!flyer.current?.animate || !from || !to || !base) return;
    const x = [from.left - base.left, to.left - base.left], y = [from.top - base.top, to.top - base.top];
    const path = trail.current;
    path?.setAttribute('d', `M ${x[0]} ${y[0]} Q 0 ${y[0]} ${x[1]} ${y[1] + to.height / 2}`);
    const trace = path?.animate([{ strokeDashoffset: 1, opacity: 0 }, { opacity: 1, offset: .45 }, { strokeDashoffset: 0, opacity: 0 }], { duration: 1000 });
    const flight = flyer.current.animate([
      { transform: `translate(${x[0]}px, ${y[0]}px)`, width: `${from.width}px`, height: `${from.height}px`, opacity: 1 },
      { transform: `translate(${(x[0] + x[1]) / 2}px, ${Math.min(y[0], y[1]) - 30}px) rotate(-3deg)`, width: `${from.width * 0.8}px`, height: `${from.height}px`, opacity: 1, offset: 0.5 },
      { transform: `translate(${x[1]}px, ${y[1]}px)`, width: `${to.width}px`, height: `${to.height}px`, opacity: 1, offset: 0.85 },
      { transform: `translate(${x[1]}px, ${y[1]}px)`, width: `${to.width}px`, height: `${to.height}px`, opacity: 0 },
    ], { duration: 900, easing: 'cubic-bezier(.5, 0, .2, 1)' });
    return () => { flight.cancel(); trace?.cancel(); };
  }, [step, still, slips]);

  const rows = slips.map((slip, i) => ({ ...slip, filed: at >= i * 2 + 2 })).sort((a, b) => a.row - b.row);
  return (
    <div ref={stage} role="group" aria-label={t('home.scene.label', language)} className="desk relative">
      <div className="desk-sources">
        {slips.map((slip, i) => (
          <span key={slip.kind} className={reading === i ? 'current' : ''}>
            {at >= i * 2 + 2 && <Check size={13} aria-hidden="true" />}{slip.kind}
          </span>
        ))}
        {!still && <button type="button" aria-label={t(paused ? 'home.play' : 'home.pause', language)} onClick={() => setPaused(!paused)}>
          {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
        </button>}
      </div>
      <div className="desk-slips">
        {slips.map((slip, i) => {
          const [before, found, after] = slip.text.split(/\[\[|\]\]/);
          return (
            <article key={slip.kind} data-slip={i} className="desk-slip" hidden={reading !== i}>
              <p>{slip.head && <strong>{slip.head} · </strong>}{slip.sub && <span>{slip.sub} — </span>}{before}<mark className={at > i * 2 ? 'is-on' : ''}>{found}</mark>{after}</p>
            </article>
          );
        })}
      </div>
      <div className="desk-list">
        <p className="text-lg font-semibold pb-3 border-b-2 border-[#141c1a]">{t('home.scene.list', language)}</p>
        <ul>
          {rows.map((row, i) => (
            <li key={row.kind} className="border-b border-[#d9dfdd] h-[3.75rem] flex items-center">
              <div data-row={i} className={`desk-row w-full flex items-center gap-3 ${row.filed ? 'is-filed' : ''}`}>
                <span className="w-4 h-4 rounded-[4px] border border-[#84918d] flex-shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-grow"><span className="block font-medium truncate">{row.task}</span><span className="block text-sm text-[#54615d] truncate">{row.who}</span></span>
                <span className={`text-sm whitespace-nowrap ${row.tone ? 'marked font-medium' : 'text-[#54615d]'}`}>{row.due}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
        <path ref={trail} pathLength="1" stroke="#d19b00" strokeWidth="2" strokeDasharray="1" opacity="0" fill="none" />
      </svg>
      <span ref={flyer} aria-hidden="true" className="absolute left-0 top-0 z-20 rounded-[3px] bg-marker opacity-0 pointer-events-none" />
    </div>
  );
};
