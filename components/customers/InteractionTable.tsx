import React, { useEffect, useState } from 'react';
import { Interaction, InteractionType } from '../../types';
import { t, tf, translateInteractionType } from '../../localization';
import { formatDate } from '../../lib/format';
import { PencilIcon, TrashIcon, DocumentIcon } from '../icons';
import { scrollToMiddle } from '../../lib/scroll';
import { Highlighted } from '../Highlighted';
import { useConfirm } from '../ConfirmDialog';

export interface FoundRecord { id: string; query: string }

export const InteractionTable: React.FC<{
    interactions: Interaction[];
    /** Said when there is nothing to show. */
    empty: string;
    language: 'en' | 'zh';
    onUpdate: (interactionId: string, patch: Partial<Omit<Interaction, 'id'>>) => void;
    onDelete: (interactionId: string) => void;
    /** The entry that was opened from the search: brought into view, with the words marked. */
    found?: FoundRecord | null;
}> = ({ interactions, empty, language, onUpdate, onDelete, found }) => {
    useEffect(() => {
        const row = found && document.getElementById(`record-${found.id}`);
        if (row) scrollToMiddle(row);
    }, [found]);
    const confirm = useConfirm();
    const remove = async (i: Interaction) => {
        if (!i.file || await confirm(`${t('interactionEdit.confirmDelete', language)}\n${tf('driveFiles.alsoTrashed', language, { n: 1 })}`, { danger: true, confirmLabel: t('bulk.delete', language) })) onDelete(i.id);
    };
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draft, setDraft] = useState<{ date: string; type: InteractionType; summary: string }>({ date: '', type: InteractionType.NOTE, summary: '' });
    const startEdit = (i: Interaction) => { setEditingId(i.id); setDraft({ date: i.date, type: i.type, summary: i.summary }); };
    const save = () => {
        if (!editingId || !draft.summary.trim() || !draft.date) return;
        onUpdate(editingId, { date: draft.date, type: draft.type, summary: draft.summary.trim() });
        setEditingId(null);
    };
    return (
    <div className="rows-stack-box overflow-x-auto">
        <table className="rows-stack w-full text-left text-sm">
            <thead className="text-xs text-text-secondary">
                <tr className="border-b border-border">
                    <th className="font-medium pr-4 py-2 w-28">{t('table.date', language)}</th>
                    <th className="font-medium pr-4 py-2 w-20">{t('table.type', language)}</th>
                    <th className="font-medium pr-4 py-2">{t('table.summary', language)}</th>
                    <th className="w-20"><span className="sr-only">{t('interactionEdit.actions', language)}</span></th>
                </tr>
            </thead>
            <tbody>
                {interactions.length > 0 ? interactions.map(interaction => editingId === interaction.id ? (
                <tr key={interaction.id} className="border-b border-border last:border-b-0 align-top bg-secondary">
                    <td className="pr-4 py-2"><input type="date" aria-label={t('table.date', language)} value={draft.date} onChange={e => setDraft(d => ({ ...d, date: e.target.value }))} className="input py-1 w-36" /></td>
                    <td className="pr-4 py-2">
                        <select aria-label={t('table.type', language)} value={draft.type} onChange={e => setDraft(d => ({ ...d, type: e.target.value as InteractionType }))} className="input py-1 w-24">
                            {Object.values(InteractionType).map(it => <option key={it} value={it}>{translateInteractionType(it, language)}</option>)}
                        </select>
                    </td>
                    <td className="pr-4 py-2">
                        <textarea autoFocus aria-label={t('table.summary', language)} value={draft.summary} rows={2} onChange={e => setDraft(d => ({ ...d, summary: e.target.value }))}
                            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); if (e.key === 'Escape') { e.stopPropagation(); setEditingId(null); } }}
                            className="input resize-y" />
                        <div className="flex gap-1.5 mt-1.5">
                            <button type="button" onClick={save} disabled={!draft.summary.trim() || !draft.date} className="btn btn-primary btn-sm">{t('closeReason.save', language)}</button>
                            <button type="button" onClick={() => setEditingId(null)} className="btn btn-ghost btn-sm">{t('modal.cancel', language)}</button>
                        </div>
                    </td>
                    <td />
                </tr>
                ) : (
                <tr key={interaction.id} id={`record-${interaction.id}`} className={`group border-b border-border last:border-b-0 align-top ${found?.id === interaction.id ? 'record-found' : ''}`}>
                    <td className="pr-4 py-2.5 whitespace-nowrap text-text-secondary tabular-nums">{formatDate(interaction.date, language)}{interaction.source === 'gmail' && <span className="ml-1 text-rose-500" title="Gmail">✉</span>}</td>
                    <td className="pr-4 py-2.5"><span className="chip">{translateInteractionType(interaction.type, language)}</span></td>
                    <td className="pr-4 py-2.5 text-text-primary whitespace-pre-wrap">
                        {found?.id === interaction.id ? <Highlighted text={interaction.summary} query={found.query} /> : interaction.summary}
                        {interaction.file && <a href={interaction.file.link} target="_blank" rel="noopener noreferrer" className="mt-1 flex items-center gap-1.5 text-text-secondary hover:text-primary"><DocumentIcon className="w-3.5 h-3.5 flex-shrink-0" /><span className="underline underline-offset-4 decoration-border break-all">{interaction.file.name}</span></a>}
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap text-right">
                        {/* Always reachable by keyboard; visually quiet until hover/focus on pointer devices. */}
                        <span className="inline-flex gap-0.5 text-text-secondary">
                            <button type="button" onClick={() => startEdit(interaction)} className="btn btn-ghost btn-icon btn-sm" aria-label={t('interactionEdit.edit', language)} title={t('interactionEdit.edit', language)}><PencilIcon className="w-3.5 h-3.5" /></button>
                            <button type="button" onClick={() => void remove(interaction)} className="btn btn-ghost btn-icon btn-sm hover:text-rose-600" aria-label={t('interactionEdit.delete', language)} title={t('interactionEdit.delete', language)}><TrashIcon className="w-3.5 h-3.5" /></button>
                        </span>
                    </td>
                </tr>
                )) : (
                <tr>
                    <td colSpan={4} className="py-6 text-text-secondary">{empty}</td>
                </tr>
                )}
            </tbody>
        </table>
    </div>
    );
};
