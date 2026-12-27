import { useCallback } from 'react';
import { Customer, CustomerStatus, Interaction, InteractionType, Meeting, NextAction } from '../types';
import { t, tf } from '../localization';
import { useToast } from '../components/Toast';
import { generateId } from '../lib/ids';
import { addDays, todayISO } from '../lib/dates';
import { withStatus } from '../lib/insights';
import { undoChange } from '../lib/undo';
import { filesOf } from '../lib/driveFiles';
import { addTodo, removeTodo, snoozedTo, todoKey, todosOf, updateTodo } from '../lib/todos';

const isClosed = (s: CustomerStatus) => s === CustomerStatus.CLOSED_WON || s === CustomerStatus.CLOSED_LOST;

// Keeps interactions newest-first and lastContact in step with the latest one.
const withInteractions = (c: Customer, interactions: Interaction[]): Customer => {
  const sorted = [...interactions].sort((a, b) => b.date.localeCompare(a.date));
  const today = todayISO();
  return { ...c, interactions: sorted, lastContact: sorted.find(i => i.date <= today)?.date ?? c.createdAt ?? c.lastContact };
};

/**
 * Every edit to the customer list. Deletes offer an undo; moving a deal to Won or Lost calls
 * onClosed so the workspace can ask for the reason. onClosed must be stable (a state setter).
 * Drive files go to the trash with what is deleted, and come back with undo.
 */
export const useCustomerActions = (
  customers: Customer[],
  setCustomers: React.Dispatch<React.SetStateAction<Customer[]>>,
  language: 'en' | 'zh',
  onClosed: (deal: { id: string; status: CustomerStatus }) => void,
  /** Puts these Drive files in the trash; the function it returns brings them back. */
  trashFiles: (ids: string[]) => () => void,
) => {
  const toast = useToast();

  const updateCustomer = useCallback((id: string, fn: (c: Customer) => Customer) => {
    setCustomers(prev => prev.map(c => (c.id === id ? fn(c) : c)));
  }, [setCustomers]);

  const handleAddInteraction = useCallback((customerId: string, data: Omit<Interaction, 'id'>): string => {
    const id = generateId();
    updateCustomer(customerId, c => ({
      ...c,
      interactions: [{ ...data, id }, ...c.interactions],
      lastContact: !c.lastContact || data.date > c.lastContact ? data.date : c.lastContact,
    }));
    return id;
  }, [updateCustomer]);

  const handleUpdateInteraction = useCallback((customerId: string, interactionId: string, patch: Partial<Omit<Interaction, 'id'>>) => {
    updateCustomer(customerId, c => withInteractions(c, c.interactions.map(i => (i.id === interactionId ? { ...i, ...patch } : i))));
  }, [updateCustomer]);

  /** Puts a summary in place of what was logged, unless the entry was edited or deleted in the meantime. A chosen type stays. */
  const handleSummarize = useCallback((customerId: string, interactionId: string, original: string, summary: string, type: InteractionType) => {
    updateCustomer(customerId, c => withInteractions(c, c.interactions.map(i => (i.id === interactionId && i.summary === original ? { ...i, summary, original, type: i.type === InteractionType.NOTE ? type : i.type } : i))));
  }, [updateCustomer]);

  const handleDeleteInteraction = useCallback((customerId: string, interactionId: string) => {
    const removed = customers.find(c => c.id === customerId)?.interactions.find(i => i.id === interactionId);
    if (!removed) return;
    updateCustomer(customerId, c => withInteractions(c, c.interactions.filter(i => i.id !== interactionId)));
    const restoreFile = removed.file ? trashFiles([removed.file.id]) : undefined;
    toast(t('interactionEdit.deleted', language), {
      actionLabel: t('undo', language),
      onAction: () => { updateCustomer(customerId, c => withInteractions(c, [removed, ...c.interactions])); restoreFile?.(); },
    });
  }, [customers, updateCustomer, toast, language, trashFiles]);

  const handleUpdateCustomer = useCallback((customerId: string, data: Partial<Omit<Customer, 'id'>>) => {
    if (data.status) {
      const { status, ...rest } = data;
      updateCustomer(customerId, c => ({ ...withStatus(c, status, todayISO()), ...rest }));
      // Saving other fields of an already closed deal must not ask for the reason again.
      if (isClosed(status) && customers.find(c => c.id === customerId)?.status !== status) onClosed({ id: customerId, status });
    } else {
      updateCustomer(customerId, c => ({ ...c, ...data }));
    }
  }, [updateCustomer, customers, onClosed]);

  const handleAddTodo = useCallback((customerId: string, todo: NextAction) => {
    updateCustomer(customerId, c => addTodo(c, todo));
  }, [updateCustomer]);

  const handleUpdateTodo = useCallback((customerId: string, key: string, patch: Omit<NextAction, 'id'>) => {
    updateCustomer(customerId, c => updateTodo(c, key, patch));
  }, [updateCustomer]);

  const handleSnooze = useCallback((customerId: string, key: string, days: number) => {
    updateCustomer(customerId, c => updateTodo(c, key, { dueDate: snoozedTo(todosOf(c).find(a => todoKey(a) === key)?.dueDate, days) }));
  }, [updateCustomer]);

  const completeTodo = (customerId: string, key: string, log: { type: InteractionType; summary: string } | null, next: NextAction | null) => {
    if (log) handleAddInteraction(customerId, { ...log, date: todayISO() });
    updateCustomer(customerId, c => (next ? addTodo(removeTodo(c, key), next) : removeTodo(c, key)));
  };

  /** Replaces the list and offers to undo just this change; edits made before pressing Undo stay. */
  const changeWithUndo = useCallback((after: Customer[], message: string, onUndo?: () => void) => {
    const before = customers;
    setCustomers(after);
    toast(message, { actionLabel: t('undo', language), onAction: () => { setCustomers(current => undoChange(before, after, current)); onUndo?.(); } });
  }, [customers, language, toast, setCustomers]);

  const handleDeleteCustomers = useCallback((ids: string[]) => {
    const files = filesOf(customers.filter(c => ids.includes(c.id)));
    changeWithUndo(customers.filter(c => !ids.includes(c.id)), t('deleted', language), files.length ? trashFiles(files) : undefined);
  }, [customers, language, changeWithUndo, trashFiles]);

  const handleBulkUpdate = useCallback((ids: string[], patch: { status?: CustomerStatus; followUpDays?: number }) => {
    setCustomers(prev => prev.map(c => {
      if (!ids.includes(c.id)) return c;
      let next = c;
      if (patch.status) next = withStatus(next, patch.status, todayISO());
      if (patch.followUpDays !== undefined) {
        next = addTodo(next, { description: next.nextAction?.description || tf('todayView.defaultAction', language, { name: next.name }), dueDate: addDays(todayISO(), patch.followUpDays) });
      }
      return next;
    }));
  }, [language, setCustomers]);

  const handleSaveMeeting = useCallback((customerId: string, meeting: Meeting) => {
    setCustomers(prev => prev.map(c => {
      const others = (c.meetings ?? []).filter(m => m.id !== meeting.id);
      if (c.id === customerId) return { ...c, meetings: [...others, meeting] };
      return others.length === (c.meetings?.length ?? 0) ? c : { ...c, meetings: others }; // moved to another customer
    }));
  }, [setCustomers]);

  const handleDeleteMeeting = useCallback((meetingId: string) => {
    changeWithUndo(customers.map(c => (c.meetings?.some(m => m.id === meetingId) ? { ...c, meetings: c.meetings.filter(m => m.id !== meetingId) } : c)), t('meetings.deleted', language));
  }, [customers, language, changeWithUndo]);

  /** Deletes a to-do without logging anything. */
  const handleDeleteTodo = useCallback((customerId: string, key: string) => {
    changeWithUndo(customers.map(c => (c.id === customerId ? removeTodo(c, key) : c)), t('todo.deleted', language));
  }, [customers, language, changeWithUndo]);

  /** Records the outcome as an interaction on the meeting's day, and what to do next as a to-do. */
  const handleLogMeeting = useCallback((customerId: string, meeting: Meeting, summary: string, next: NextAction | null) => {
    updateCustomer(customerId, c => withInteractions({
      ...(next ? addTodo(c, next) : c),
      meetings: (c.meetings ?? []).map(m => (m.id === meeting.id ? { ...m, logged: true } : m)),
    }, [{ id: generateId(), type: InteractionType.MEETING, date: meeting.date, summary: `${meeting.title}: ${summary}` }, ...c.interactions]));
    toast(t('meetings.outcomeSaved', language));
  }, [updateCustomer, toast, language]);

  const handleMoveCustomer = (draggedId: string, newStatus: CustomerStatus, newIndexInColumn: number) => {
    const dragged = customers.find(c => c.id === draggedId);
    if (!dragged) return;
    const statusChanged = dragged.status !== newStatus;
    setCustomers(current => {
      const draggedCustomer = current.find(c => c.id === draggedId);
      if (!draggedCustomer) return current;
      const without = current.filter(c => c.id !== draggedId);
      const column = without.filter(c => c.status === newStatus);
      const before = column[newIndexInColumn];
      const updated = withStatus(draggedCustomer, newStatus, todayISO());
      let insertionIndex: number;
      if (before) insertionIndex = without.findIndex(c => c.id === before.id);
      else if (column.length) insertionIndex = without.findIndex(c => c.id === column[column.length - 1].id) + 1;
      else insertionIndex = without.length;
      const next = [...without];
      next.splice(insertionIndex, 0, updated);
      return next;
    });
    if (statusChanged && isClosed(newStatus)) onClosed({ id: draggedId, status: newStatus });
  };

  return {
    updateCustomer, handleAddInteraction, handleUpdateInteraction, handleSummarize, handleDeleteInteraction, handleUpdateCustomer,
    handleAddTodo, handleUpdateTodo, handleDeleteTodo, handleSnooze, completeTodo, handleDeleteCustomers, handleBulkUpdate, handleMoveCustomer, changeWithUndo,
    handleSaveMeeting, handleDeleteMeeting, handleLogMeeting,
  };
};
