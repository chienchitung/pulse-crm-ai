import { describe, expect, it } from 'vitest';
import { Customer, CustomerStatus } from '../types';
import { addTodo, removeTodo, snoozedTo, todoKey, todosOf, updateTodo } from '../lib/todos';
import { mergeRemote, snapshotOf } from '../lib/sync';
import { buildWorkList } from '../lib/insights';
import { calendarItems, suggestedStart } from '../lib/meetings';
import { exportCSV, exportJSON, readCustomers } from '../lib/storage';
import { fromRow, toRow } from '../lib/customerRow';
import { buildImport } from '../lib/csvImport';

const TODAY = '2026-06-10';
const base = (patch: Partial<Customer> = {}): Customer => ({
  id: 'c', name: '王小明', company: '甲公司', email: '', status: CustomerStatus.PROSPECT, lastContact: TODAY, interactions: [], ...patch,
});
/** As an older version saved it: one to-do, without an id. */
const old = () => base({ nextAction: { description: '寄報價', dueDate: '2026-06-12' } });
const words = (c: Customer) => todosOf(c).map(a => a.description);

describe('to-dos', () => {
  it('adds to an older record without losing its to-do, soonest first', () => {
    const c = addTodo(addTodo(old(), { description: '打電話', dueDate: '2026-06-11' }), { description: '寄樣品', dueDate: '' });
    expect(words(c)).toEqual(['打電話', '寄報價', '寄樣品']);
    expect(c.nextAction?.description).toBe('打電話');
    expect(new Set(todosOf(c).map(todoKey)).size).toBe(3);
  });
  it('takes the same words again as a new date', () => {
    expect(todosOf(addTodo(old(), { description: '寄報價', dueDate: '2026-06-20' }))).toEqual([{ description: '寄報價', dueDate: '2026-06-20' }]);
  });
  it('changes and removes just the one meant', () => {
    const c = addTodo(old(), { description: '打電話', dueDate: '2026-06-11' });
    const quote = todoKey(todosOf(c)[1]);
    expect(words(removeTodo(c, quote))).toEqual(['打電話']);
    expect(removeTodo(c, quote).otherActions).toBeUndefined();
    expect(words(updateTodo(c, quote, { dueDate: '2026-06-01' }))).toEqual(['寄報價', '打電話']);
  });
  it('puts off from today when already due', () => {
    expect(snoozedTo('2026-06-01', 1, TODAY)).toBe('2026-06-11');
    expect(snoozedTo('2026-06-20', 7, TODAY)).toBe('2026-06-27');
    expect(snoozedTo('', 1, TODAY)).toBe('2026-06-11');
  });
});

describe('to-dos on two devices', () => {
  const merge = (was: Customer, mine: Customer, theirs: Customer) => mergeRemote(snapshotOf([was]), [mine], [theirs])[0];
  it('keeps what each side added', () => {
    const merged = merge(old(), addTodo(old(), { description: '手機加的', dueDate: '2026-06-11' }), addTodo(old(), { description: '電腦加的', dueDate: '2026-06-13' }));
    expect(words(merged)).toEqual(['手機加的', '寄報價', '電腦加的']);
  });
  it('keeps a sooner one added there when the first was put off here', () => {
    const merged = merge(old(), updateTodo(old(), 'next', { dueDate: '2026-06-19' }), addTodo(old(), { description: '打電話', dueDate: '2026-06-11' }));
    expect(todosOf(merged).map(a => [a.description, a.dueDate])).toEqual([['打電話', '2026-06-11'], ['寄報價', '2026-06-19']]);
  });
  it('does not bring back one finished on the other side', () => {
    const both = addTodo(old(), { description: '打電話', dueDate: '2026-06-11' });
    expect(words(merge(both, addTodo(both, { description: '新的', dueDate: '' }), removeTodo(both, 'next')))).toEqual(['打電話', '新的']);
  });
  it('leaves the file alone when only something else changed here', () => {
    const theirs = addTodo(old(), { description: '打電話', dueDate: '2026-06-11' });
    expect(merge(old(), { ...old(), phone: '02' }, theirs)).toEqual({ ...theirs, phone: '02' });
  });
});

describe('to-dos elsewhere', () => {
  const two = () => addTodo(old(), { description: '打電話', dueDate: TODAY });
  it('are each a line on Today, also without a date', () => {
    const c = addTodo(two(), { description: '寄樣品', dueDate: '' });
    expect(buildWorkList([c], TODAY).map(i => [i.kind, i.todo?.description])).toEqual([['dueToday', '打電話'], ['undated', '寄樣品'], ['upcoming', '寄報價']]);
  });
  it('are each in the calendar', () => {
    expect([...calendarItems([two()], TODAY, '2026-06-30').values()].flat().map(i => i.title)).toEqual(['打電話', '寄報價']);
  });
  it('survive the file, the database row and the CSV', () => {
    expect(words(readCustomers(exportJSON([two()]))!.customers[0])).toEqual(['打電話', '寄報價']);
    expect(words(fromRow(toRow(two())))).toEqual(['打電話', '寄報價']);
    expect(fromRow(toRow(old())).otherActions).toBeUndefined();
    expect(exportCSV([two()])).toContain('打電話; 寄報價 (2026-06-12)');
  });
});

it('suggests a meeting time that is still to come', () => {
  expect(suggestedStart('2026-06-11', TODAY, '15:20')).toBe('10:00');
  expect(suggestedStart(TODAY, TODAY, '08:10')).toBe('10:00');
  expect(suggestedStart(TODAY, TODAY, '15:20')).toBe('16:00');
  expect(suggestedStart(TODAY, TODAY, '23:20')).toBe('23:00');
});

it('gives imported amounts without a currency the usual one, and says so', () => {
  const read = (csv: string) => buildImport(csv, [], TODAY, 'TWD');
  expect(read('姓名,公司,交易金額\n王,甲,150000')).toMatchObject({ assumedCurrency: 'TWD', customers: [{ dealCurrency: 'TWD', dealValue: 150000 }] });
  expect(read('姓名,公司,交易金額,幣別\n王,甲,150000,USD').assumedCurrency).toBeUndefined();
});
