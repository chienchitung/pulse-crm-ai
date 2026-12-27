import { expect, it } from 'vitest';
import { joinSpeech } from '../hooks/useDictation';

it('adds spoken text, with a space only between Latin words', () => {
  expect(joinSpeech('', ' hello')).toBe('hello');
  expect(joinSpeech('Call back', ' tomorrow')).toBe('Call back tomorrow');
  expect(joinSpeech('明天', '打電話')).toBe('明天打電話');
  expect(joinSpeech('note ', 'two')).toBe('note two');
});
