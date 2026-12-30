import type { CustomerDraft } from '../types';
import React, { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import Modal from './Modal';
import { t } from '../localization';
import { prepareCard } from '../lib/driveFiles';
import { toBase64 } from '../lib/documents';
import { extractCustomerFromCard } from '../services/geminiService';
import { aiErrorMessage } from './Dialogs';
import { AiUsageHint } from './AiUsage';

/** The picture of a file, for as long as it is shown. */
export const usePhotoUrl = (photo: File | null) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!photo) return setUrl('');
    const next = URL.createObjectURL(photo);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo]);
  return url;
};

/** Takes or picks a photo of a business card, and hands over what it says. */
export const CardScanModal: React.FC<{
  onClose: () => void;
  onScanned: (prefill: CustomerDraft, photo: File) => void;
  savesPhoto: boolean;
  language: 'en' | 'zh';
}> = ({ onClose, onScanned, savesPhoto, language }) => {
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const closed = useRef(false);
  const url = usePhotoUrl(photo);
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);

  const read = async (file: File) => {
    setError('');
    const small = await prepareCard(file);
    if (closed.current) return;
    if (!small) return setError(t('card.unreadable', language));
    setPhoto(small);
    try {
      const found = await extractCustomerFromCard({ mimeType: small.type, data: await toBase64(small) }, language);
      if (closed.current) return;
      if (!found.name && !found.company) { setError(t('card.empty', language)); return setPhoto(null); }
      const { name, company, email, phone, jobTitle, address, taxId } = found;
      onScanned({ name, company, email, phone, phoneChoices: found.phoneChoices, jobTitle, address, taxId }, small);
    } catch (e) {
      if (closed.current) return;
      setError(aiErrorMessage(e, language));
      setPhoto(null);
    }
  };

  return (
    <Modal size="sm" isOpen onClose={onClose} title={t('card.title', language)}>
      <input ref={input} type="file" accept="image/*" className="hidden" aria-label={t('card.choose', language)}
        onChange={e => { const file = e.target.files?.[0]; if (file) void read(file); e.target.value = ''; }} />
      {photo ? (
        <div className="space-y-3">
          <img src={url} alt="" className="w-full max-h-64 object-contain rounded-md bg-secondary" />
          <p role="status" className="text-sm text-center text-text-secondary">{t('card.reading', language)}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-text-secondary">{t(savesPhoto ? 'card.helpDrive' : 'card.help', language)}</p>
          <button type="button" autoFocus onClick={() => input.current?.click()} className="btn btn-primary w-full h-11"><Camera className="w-4 h-4" aria-hidden="true" />{t('card.choose', language)}</button>
          {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          <AiUsageHint language={language} />
        </div>
      )}
    </Modal>
  );
};
