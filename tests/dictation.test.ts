import { expect, it } from 'vitest';
import { joinSpeech, readSpeech } from '../hooks/useDictation';

it('adds spoken text, with a space only between Latin words', () => {
  expect(joinSpeech('', ' hello')).toBe('hello');
  expect(joinSpeech('Call back', ' tomorrow')).toBe('Call back tomorrow');
  expect(joinSpeech('明天', '打電話')).toBe('明天打電話');
  expect(joinSpeech('note ', 'two')).toBe('note two');
});

const result = (transcript: string, isFinal: boolean, confidence?: number) => ({ isFinal, 0: { transcript, confidence } });

it('keeps what is settled apart from what may still change', () => {
  expect(readSpeech([result('寄報價單', true, 0.9), result('約', false, 0), result('時間', false, 0)])).toEqual({ settled: '寄報價單', guess: '約時間' });
  expect(readSpeech([result('Send it', true), result(' tomorrow', true)])).toEqual({ settled: 'Send it tomorrow', guess: '' });
});

it('does not repeat the sentence Chrome on Android reports again with every word', () => {
  const heard = [result('下週', true, 0), result('下週二寄', true, 0), result('下週二寄報價單', true, 0)];
  expect(readSpeech(heard)).toEqual({ settled: '', guess: '下週二寄報價單' });
  expect(readSpeech([...heard, result('下週二寄報價單', true, 0.92), result('再約', true, 0)])).toEqual({ settled: '下週二寄報價單', guess: '再約' });
});
