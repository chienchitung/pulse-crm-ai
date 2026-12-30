import React, { useState } from 'react';
import { ContactRound, FilePenLine, Mail, Pause, PhoneCall, Play } from 'lucide-react';
import { t } from '../../localization';

type Language = 'en' | 'zh';
/** `text` has one [[part]] the highlighter picks out. `row` is where that part ends up in the list. */
interface Slip { kind: string; head?: string; sub?: string; text: string; row: number; task: string; who: string; due: string; tone?: 'today' }

const SLIPS: Record<Language, Slip[]> = {
  zh: [
    { kind: '通話筆記', text: 'Sarah 想先買 20 個帳號，預算抓 18 萬，還要跟主管討論。[[下週三前寄報價單]]，順便附導入時程。', row: 2, task: '寄報價單', who: 'Sarah，好日子設計', due: '週三' },
    { kind: '郵件', head: 'Re: 試用問題', sub: 'James', text: '試用起來很順，但主管擔心搬資料會停機。[[今天下午能和工程師談談嗎？]]', row: 0, task: '約工程師開會', who: 'James，立晴電子', due: '今天', tone: 'today' },
    { kind: '合約', head: '車隊系統合約', sub: 'Michael，順路物流', text: '本合約自簽署日起生效，[[至 1 月 15 日止]]，期滿前雙方得另議續約。', row: 3, task: '談車隊系統續約', who: 'Michael，順路物流', due: '1/15 到期' },
    { kind: '名片', head: 'Emily', sub: '採購經理，大樹家具', text: '展場聊過，對年約有興趣，[[明天打給她]]', row: 1, task: '打電話', who: 'Emily，大樹家具', due: '明天' },
  ],
  en: [
    { kind: 'Call notes', text: 'Sarah wants 20 seats to start, budget around $6k, has to check with her manager. [[Send the quote by Wednesday]] and add the rollout plan.', row: 2, task: 'Send the quote', who: 'Sarah Miller, Greenfield Design', due: 'Wed' },
    { kind: 'Email', head: 'Re: Trial question', sub: 'James Carter', text: 'The trial has gone well, but my manager worries about downtime. [[Can we talk to an engineer this afternoon?]]', row: 0, task: 'Set up a call with an engineer', who: 'James Carter, Summit Electronics', due: 'Today', tone: 'today' },
    { kind: 'Contract', head: 'Fleet system contract', sub: 'Michael Brown, Lakeside Logistics', text: 'This agreement takes effect on signing and [[ends on January 15]], before which the parties may agree on a renewal.', row: 3, task: 'Discuss the fleet system renewal', who: 'Michael Brown, Lakeside Logistics', due: 'Ends 1/15' },
    { kind: 'Business card', head: 'Emily Wilson', sub: 'Purchasing Manager, Oakwood Furniture', text: 'Met at the fair, interested in a yearly plan, [[call her tomorrow]]', row: 1, task: 'Call', who: 'Emily Wilson, Oakwood Furniture', due: 'Tomorrow' },
  ],
};

const SOURCES = [PhoneCall, Mail, FilePenLine, ContactRound];

export const DeskScene: React.FC<{ language: Language; still: boolean }> = ({ language, still }) => {
  const slips = SLIPS[language];
  const [reading, setReading] = useState(0);
  const [paused, setPaused] = useState(false);
  const rows = [...slips].sort((a, b) => a.row - b.row);
  return (
    <div role="group" aria-label={t('home.scene.label', language)} className="desk" data-paused={paused || still}>
      <div className="desk-sources">
        {slips.map((slip, i) => {
          const Icon = SOURCES[i];
          return (
            <button key={slip.kind} type="button" aria-pressed={i === reading}
              onClick={() => { setReading(i); setPaused(true); }}>
              <Icon size={17} aria-hidden="true" />{slip.kind}
              {reading === i && !still && <span aria-hidden="true" className="desk-progress"
                onAnimationEnd={() => setReading(current => (current + 1) % slips.length)} />}
            </button>
          );
        })}
        {!still && <button type="button" aria-label={t(paused ? 'home.play' : 'home.pause', language)} onClick={() => setPaused(!paused)}>
          {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
        </button>}
      </div>
      <div className="desk-slips">
        {slips.map((slip, i) => {
          const [before, found, after] = slip.text.split(/\[\[|\]\]/);
          return (
            <article key={slip.kind} data-slip={i} className="desk-slip" hidden={reading !== i}>
              <p>{slip.head && <strong>{slip.head} · </strong>}{slip.sub && <span>{slip.sub} — </span>}{before}<mark className={reading === i ? 'is-on' : ''}>{found}</mark>{after}</p>
            </article>
          );
        })}
      </div>
      <svg className="desk-pulse" viewBox="0 0 200 36" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <path key={reading} pathLength="1" d="M0 18 H68 L76 13 L82 18 H90 L96 32 L103 3 L110 24 L116 18 H126 Q134 8 142 18 H200" />
      </svg>
      <div className="desk-list">
        <p className="text-lg font-semibold pb-3 border-b-2 border-[#141c1a]">{t('home.scene.list', language)}</p>
        <ul>
          {rows.map((row, i) => (
            <li key={row.kind} className="border-b border-[#d9dfdd] h-[3.75rem] flex items-center">
              <div data-row={i} className={`desk-row w-full flex items-center gap-3 ${row.row === slips[reading].row ? 'is-filed' : ''}`}>
                <span className="w-4 h-4 rounded-[4px] border border-[#84918d] flex-shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-grow"><span className="block font-medium truncate">{row.task}</span><span className="block text-sm text-[#54615d] truncate">{row.who}</span></span>
                <span className={`text-sm whitespace-nowrap ${row.tone ? 'marked font-medium' : 'text-[#54615d]'}`}>{row.due}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-center mt-3 text-text-secondary">{t('home.review', language)}</p>
    </div>
  );
};
