import { Customer, NextAction } from '../types';
import { generateId } from './ids';
import { addDays, todayISO } from './dates';

// A customer's to-dos. The soonest one is `nextAction`, where it has always been (older files, exports and
// other readers of the file know it there); the rest are in `otherActions`.

/** How a to-do is referred to. One from an older version or a form has no id; on every device it is this one. */
const FIRST = 'next';
export const todoKey = (a: NextAction) => a.id ?? FIRST;

const byDate = (a: NextAction, b: NextAction) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');

/** All of them, soonest first, those without a date last. */
export const todosOf = (c: Customer): NextAction[] => {
  const seen = new Set<string>();
  return [...(c.nextAction ? [c.nextAction] : []), ...(c.otherActions ?? [])]
    .filter(a => !seen.has(todoKey(a)) && seen.add(todoKey(a)))
    .sort(byDate);
};

export const withTodos = (c: Customer, todos: NextAction[]): Customer => {
  const [first, ...rest] = [...todos].sort(byDate);
  const others = { ...c, nextAction: first };
  if (first?.id === FIRST) others.nextAction = { description: first.description, dueDate: first.dueDate };
  if (rest.length) others.otherActions = rest.map(a => ({ ...a, id: todoKey(a) }));
  else delete others.otherActions;
  return others;
};

/** Adds a to-do. The same words again mean the same to-do, on a new date. */
export const addTodo = (c: Customer, { description, dueDate }: NextAction): Customer => {
  const todos = todosOf(c);
  const known = todos.find(a => a.description === description);
  if (known) return withTodos(c, todos.map(a => (a === known ? { ...a, dueDate } : a)));
  return withTodos(c, [...todos, { id: generateId(), description, dueDate }]);
};

/** The date after putting it off: counted from today when it was already due. */
export const snoozedTo = (due: string | undefined, days: number, today = todayISO()) => addDays(due && due > today ? due : today, days);

export const updateTodo = (c: Customer, key: string, patch: Partial<Omit<NextAction, 'id'>>): Customer =>
  withTodos(c, todosOf(c).map(a => (todoKey(a) === key ? { ...a, ...patch } : a)));

export const removeTodo = (c: Customer, key: string): Customer =>
  withTodos(c, todosOf(c).filter(a => todoKey(a) !== key));
