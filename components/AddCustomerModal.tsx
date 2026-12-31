import { ProductFields, ProductRow, rowsMissingName, toProducts, toRows } from './ProductFields';
import type { CustomerDraft } from '../types';
import React, { useState, useEffect, useRef } from 'react';
import { CURRENCIES, defaultDealCurrency, rememberDealCurrency } from '../lib/currency';
import { DealAmount } from './Currency';
import { FollowUpSuggestion } from './FollowUpSuggestion';
import { daysBetween, addDays, todayISO } from '../lib/dates';
import { ChevronRight, Sparkles, Pencil, BriefcaseBusiness, Building2 } from 'lucide-react';
import Modal from './Modal';
import { FieldError } from './FieldError';
import { withTodos, removeTodo, todoKey, todosOf, updateTodo } from '../lib/todos';
import { t, translateStatus } from '../localization';
import { Customer, CustomerStatus, NextAction } from '../types';
import { PlusIcon, TrashIcon, PasteIcon } from './icons';
import { ContactRound } from 'lucide-react';

import { generateId } from '../lib/ids';
import { RegisteredCompany, registryOf } from '../lib/companies';
import { useConfirm } from './ConfirmDialog';
import { CompanyLookup } from './CompanyLookup';
import { usePhotoUrl } from './CardScanModal';

type FieldErrors = Partial<Record<'name' | 'company' | 'email' | 'dealValue' | 'description', string>>;

interface AddCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Partial<Customer>, customerId?: string) => void;
  customerToEdit: Customer | null;
  /** Pre-filled values for a new customer (e.g. from smart capture). */
  aiFilled: boolean;
  prefill?: CustomerDraft | null;
  /** The business card the values were read from, shown for checking. */
  /** Ways to have the AI fill in the form of a new customer; they open on top of it. */
  onScanCard?: () => void;
  onPasteText?: () => void;
  cardPhoto?: File | null;
  /** Whether that photo will be kept on the user's Drive. */
  savesCard?: boolean;
  /** Existing customers, used to warn about likely duplicates when adding. */
  existing?: Customer[];
  onOpenExisting?: (customerId: string) => void;
  language: 'en' | 'zh';
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Same email (case-insensitive) or same name + company counts as a likely duplicate. */
export const findDuplicate = (existing: Customer[], name: string, company: string, email: string) =>
  existing.find(c =>
    (email.trim() && c.email && norm(c.email) === norm(email)) ||
    (norm(c.name) === norm(name) && norm(c.company) === norm(company)));

const getInitialState = (customer: Partial<Customer> | null, language: 'en' | 'zh') => {
    // An amount saved without a currency is in USD; a new one is in what the user works with.
    const currency = customer?.dealCurrency || (customer?.dealValue != null ? 'USD' : defaultDealCurrency(language));
    if (customer) {
        return {
            dealCurrency: currency,
            status: customer.status ?? CustomerStatus.LEAD,
            name: customer.name || '',
            company: customer.company || '',
            email: customer.email || '',
            phone: customer.phone || '',
            internalNote: customer.internalNote ?? '',
            jobTitle: customer.jobTitle || '',
            taxId: customer.taxId || '',
            address: customer.address || '',
            registry: customer.registry,
            dealValue: customer.dealValue?.toString() || '',
            keyContacts: customer.keyContacts?.length ? [...customer.keyContacts] : [{ id: generateId(), name: '', title: '' }],
            products: toRows(customer.products),
            customerPainPoints: customer.customerPainPoints?.length ? [...customer.customerPainPoints] : [''],
            competitors: customer.competitors?.length ? [...customer.competitors] : [''],
            nextAction: {
                description: customer.nextAction?.description || '',
                dueDate: customer.nextAction?.dueDate || '',
            },
        };
    }
    return {
        dealCurrency: currency,
        status: CustomerStatus.LEAD,
        name: '',
        company: '',
        email: '',
        phone: '',
        jobTitle: '', internalNote: '',
        taxId: '',
        address: '',
        registry: undefined as Customer['registry'],
        dealValue: '',
        keyContacts: [{ id: generateId(), name: '', title: '' }],
        products: [] as ProductRow[],
        customerPainPoints: [''],
        competitors: [''],
        nextAction: { description: '', dueDate: '' },
    };
};


type FormState = ReturnType<typeof getInitialState>;

/** What the AI read goes over the form that is already open; fields it found nothing for keep what was typed. */
const fillIn = (typed: FormState, read: Partial<Customer>, language: 'en' | 'zh'): FormState => {
  const next = getInitialState(read, language);
  const blank = (v: unknown): boolean => v === undefined || v === '' || (Array.isArray(v) ? v.every(x => blank(x?.name ?? x)) : typeof v === 'object' && !(v as { description?: string })?.description);
  const kept = Object.fromEntries(Object.entries(next).map(([k, v]) => [k, blank(v) ? typed[k as keyof FormState] : v])) as FormState;
  return {
    ...kept,
    status: read.status ?? typed.status,
    dealCurrency: read.dealCurrency ?? typed.dealCurrency,
    // The register's details belong to the company that was there before.
    ...(next.company && next.company !== typed.company ? { registry: next.registry, taxId: next.taxId, address: next.address } : {}),
  };
};

const AddCustomerModal: React.FC<AddCustomerModalProps> = ({ isOpen, onClose, onSave, customerToEdit, prefill, aiFilled, onScanCard, onPasteText, cardPhoto = null, savesCard = false, existing = [], onOpenExisting, language }) => {
  const [initial, setInitial] = useState(() => getInitialState(customerToEdit ?? prefill ?? null, language));
  const [formData, setFormData] = useState(initial);
  const formRef = useRef(formData);
  formRef.current = formData;
  const [error, setError] = useState('');
  const isEditMode = !!customerToEdit;
  const confirm = useConfirm();
  const contactRef = useRef<HTMLDetailsElement>(null);
  const [extra, setExtra] = useState<NextAction[]>([]);
  const [applied, setApplied] = useState(false);
  const discard = extra.length || formData !== initial || (!isEditMode && (aiFilled || prefill?.name)) ? t('modal.discard', language) : undefined;
  const cardUrl = usePhotoUrl(cardPhoto);
  const zh = language === 'zh';
  const dealSection = useRef<HTMLDetailsElement>(null);
  const today = todayISO();
  const monday = addDays(today, 7 - ((new Date(today + 'T12:00:00').getDay() + 6) % 7));
  const { nextAction, dealValue, dealCurrency, status } = formData;
  const since = customerToEdit?.lastContact ? daysBetween(customerToEdit.lastContact, today) : null;
  const openContact = () => {
    if (!contactRef.current) return;
    contactRef.current.open = true;
    document.getElementById('customer-name')?.focus();
    contactRef.current.scrollIntoView({ block: 'start' });
  };
  const moreCount = [formData.taxId, formData.address, formData.internalNote, ...formData.keyContacts.map(c => c.name)].filter(v => v?.trim()).length;
  const dealSummary = [translateStatus(status, language), dealValue && dealCurrency + ' ' + Number(dealValue).toLocaleString('en-US')].filter(Boolean).join(' · ');
  const fromAI = !isEditMode && aiFilled ? prefill : null;
  const phoneChoices = fromAI?.phoneChoices ?? [];
  const mark = (key: keyof FormState) => {
    const source = fromAI?.[key];
    if (source == null || source === '' || (Array.isArray(source) && !source.length) || formData[key] !== initial[key]) return null;
    return <span className="ml-1 inline-flex items-center gap-1 text-primary"><Sparkles size={12} aria-hidden="true" />AI</span>;
  };
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) {
        setError('');
        setExtra([]);
        setApplied(false);
        const state = wasOpen.current && !customerToEdit && prefill ? fillIn(formRef.current, prefill, language) : getInitialState(customerToEdit ?? prefill ?? null, language);
        setInitial(state);
        setFormData(state);
    }
    wasOpen.current = isOpen;
  }, [isOpen, customerToEdit, prefill, language]);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [duplicate, setDuplicate] = useState<Customer | null>(null);
  // A ref (not state) so "Add anyway" takes effect within the same submit.
  const allowDuplicate = useRef(false);
  useEffect(() => { if (isOpen) { setFieldErrors({}); setDuplicate(null); allowDuplicate.current = false; } }, [isOpen]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    // What the register said is about the company that was picked there, not about another one typed over it.
    const other = (name === 'company' || name === 'taxId') && !!formData.registry;
    setFormData(prev => ({ ...prev, ...(other ? { registry: undefined, ...(name === 'company' ? { taxId: '' } : {}) } : {}), [name]: value }));
    if (name === 'dealCurrency') rememberDealCurrency(value);
    if (['name', 'company', 'email'].includes(name)) { setDuplicate(null); allowDuplicate.current = false; }
    // Clear a field's error as soon as the user edits it.
    setFieldErrors(prev => (name in prev ? { ...prev, [name]: undefined } : prev));
  };
  
  const pickCompany = (c: RegisteredCompany) => {
    setFormData(prev => ({ ...prev, company: c.name, taxId: c.taxId, address: c.address || prev.address, registry: registryOf(c) }));
    setFieldErrors(prev => ({ ...prev, company: undefined }));
    setDuplicate(null);
    allowDuplicate.current = false;
  };

  const handleNextActionChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, nextAction: { ...prev.nextAction, [name]: value } }));
    setFieldErrors(prev => ({ ...prev, description: undefined }));
  };

  const handleDynamicListChange = (listName: 'customerPainPoints' | 'competitors', index: number, value: string) => {
    const newList = [...formData[listName]];
    newList[index] = value;
    setFormData(prev => ({ ...prev, [listName]: newList }));
  };

  const addDynamicListItem = (listName: 'customerPainPoints' | 'competitors') => {
    setFormData(prev => ({ ...prev, [listName]: [...prev[listName], ''] }));
  };

  const handleContactChange = (index: number, field: 'name' | 'title', value: string) => {
    const newContacts = [...formData.keyContacts];
    newContacts[index] = { ...newContacts[index], [field]: value };
    setFormData(prev => ({ ...prev, keyContacts: newContacts }));
  };

  const addContact = () => {
    setFormData(prev => ({ ...prev, keyContacts: [...prev.keyContacts, { id: generateId(), name: '', title: '' }] }));
  };
  
  const removeListItem = (listName: 'keyContacts' | 'customerPainPoints' | 'competitors', index: number) => {
    if (formData[listName].length > 1) {
        const newList = formData[listName].filter((_, i) => i !== index);
        setFormData(prev => ({ ...prev, [listName]: newList }));
    }
  };

  /** The form shows the soonest to-do. The customer's others stay as they are. */
  const todosAfter = (typed: NextAction): Pick<Customer, 'nextAction' | 'otherActions'> => {
    const first = customerToEdit && todosOf(customerToEdit)[0];
    const edited = customerToEdit && first
      ? (typed.description ? updateTodo(customerToEdit, todoKey(first), typed) : removeTodo(customerToEdit, todoKey(first)))
      : undefined;
    const rows = edited ? todosOf(edited) : typed.description ? [typed] : [];
    // Explicitly adding a task must keep the original even when their descriptions match.
    const { nextAction, otherActions } = withTodos(suggestionContext, [...rows, ...extra.map(a => ({ ...a, description: a.description.trim() }))]);
    return { nextAction, otherActions };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const { dealCurrency, status, name, company, email, phone, jobTitle, taxId, address, registry, dealValue, products, keyContacts, customerPainPoints, competitors, nextAction } = formData;
    // In-app validation (localized, shown next to each field) instead of the browser's own bubbles.
    const zh = language === 'zh';
    const errors: FieldErrors = {};
    if (!name.trim()) errors.name = zh ? '請輸入姓名。' : 'Enter a name.';
    if (!company.trim()) errors.company = zh ? '請輸入公司名稱。' : 'Enter a company.';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = zh ? 'Email 格式不正確，例如 name@company.com。' : 'Enter a valid email, e.g. name@company.com.';
    if (dealValue !== '' && !(Number(dealValue) >= 0)) errors.dealValue = zh ? '金額不能是負數。' : 'Amount cannot be negative.';
    if (nextAction.dueDate && !nextAction.description.trim()) errors.description = t('todo.needDescription', language);
    setFieldErrors(errors);
    const firstInvalid = (['name', 'company', 'email', 'dealValue', 'description'] as const).find(k => errors[k]);
    if (firstInvalid) {
      const field = document.getElementById(`customer-${firstInvalid}`);
      const group = field?.closest('details');
      if (group) group.open = true;
      field?.focus();
      return;
    }

    const invalidExtra = extra.find(a => !a.description.trim());
    if (invalidExtra) {
      document.getElementById('extra-' + invalidExtra.id)?.focus();
      setError(t('todo.needDescription', language));
      return;
    }
    if (rowsMissingName(products)) {
      if (dealSection.current) dealSection.current.open = true;
      setError(t('products.needName', language));
      return;
    }
    setError('');
    const finalData: Partial<Customer> = {
        dealCurrency, status, name: name.trim(), company: company.trim(), email: email.trim(),
        internalNote: formData.internalNote.trim() || undefined,
        phone: phone.trim() || undefined, jobTitle: jobTitle.trim() || undefined, taxId: taxId.trim() || undefined, address: address.trim() || undefined, registry,
        dealValue: dealValue ? parseFloat(dealValue) : undefined,
        products: toProducts(products),
        keyContacts: keyContacts.filter(c => c.name.trim() !== ''),
        customerPainPoints: customerPainPoints.map(p => p.trim()).filter(p => p !== ''),
        competitors: competitors.map(c => c.trim()).filter(c => c !== ''),
        ...todosAfter({ description: nextAction.description.trim(), dueDate: nextAction.dueDate }),
    };
    if (!customerToEdit && !allowDuplicate.current) {
      const dup = findDuplicate(existing, name, company, email);
      if (dup) {
        setDuplicate(dup);
        e.currentTarget.parentElement?.scrollTo({ top: 0 });
        return;
      }
    }
    onSave(finalData, customerToEdit?.id);
  };

  const suggestionContext: Customer = {
    id: customerToEdit?.id ?? 'draft', name: formData.name.trim(), company: formData.company.trim(),
    email: '', jobTitle: formData.jobTitle, status, dealCurrency,
    dealValue: dealValue ? Number(dealValue) : undefined,
    customerPainPoints: formData.customerPainPoints.filter(Boolean), competitors: formData.competitors.filter(Boolean),
    products: toProducts(formData.products), interactions: customerToEdit?.interactions ?? [],
    lastContact: customerToEdit?.lastContact ?? today,
    nextAction: nextAction.description.trim() ? nextAction : undefined,
    otherActions: [...(customerToEdit ? todosOf(customerToEdit).slice(1) : []), ...extra],
  };

  const renderDynamicList = (listName: 'customerPainPoints' | 'competitors', labelKey: string, addActionKey: string) => (
    <div>
        <label className="block text-xs font-medium text-text-secondary mb-1">{zh && listName === 'customerPainPoints' ? '客戶需求與挑戰' : t(labelKey, language)}{mark(listName)}</label>
        <div className="space-y-2">
            {formData[listName].map((item, index) => (
                <div key={index} className="flex items-center gap-2">
                    <textarea
                        aria-label={`${t(labelKey, language)} ${index + 1}`}
                        value={item}
                        placeholder={listName === 'customerPainPoints' ? (zh ? '例如：整合分散在試算表的客戶資料' : 'Consolidate contacts from spreadsheets') : 'HubSpot, Salesforce'}
                        onChange={(e) => handleDynamicListChange(listName, index, e.target.value)}
                        className="input resize-y"
                        rows={2}
                    />
                    <button
                        type="button"
                        onClick={() => removeListItem(listName, index)}
                        className={`p-2 text-text-secondary hover:text-red-500 transition ${formData[listName].length === 1 ? 'opacity-0 cursor-default' : ''}`}
                        disabled={formData[listName].length === 1}
                        aria-label={t('modal.remove', language)}
                    >
                        <TrashIcon className="w-4 h-4" />
                    </button>
                </div>
            ))}
        </div>
        <button type="button" onClick={() => addDynamicListItem(listName)} className="btn btn-ghost btn-sm mt-2 text-primary">
            <PlusIcon className="w-4 h-4" />
            {t(addActionKey, language)}
        </button>
    </div>
  );


  const contactFields = <div className="space-y-3">
        <div>
          {!isEditMode && <h3 className="card-title">{zh ? '基本資料' : 'Contact details'}</h3>}
          <p className="text-sm text-text-secondary mt-1">{zh ? '只需填寫姓名與公司名稱，其餘可稍後補充。' : 'Only name and company are required.'}</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 items-start">
                <div>
                  <label htmlFor="customer-name" className="block text-xs font-medium text-text-secondary mb-1">{t('modal.fullName', language)} *{mark('name')}</label>
                  <input type="text" id="customer-name" autoComplete="name" name="name" value={formData.name} onChange={handleInputChange} aria-invalid={!!fieldErrors.name} aria-describedby={fieldErrors.name ? "customer-name-error" : undefined} className={`input ${fieldErrors.name ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20" : ""}`} required autoFocus={!isEditMode && !fromAI && !window.matchMedia('(pointer: coarse)').matches} />
                  <FieldError id="customer-name-error" message={fieldErrors.name} />
                </div>
                <div>
                  <label htmlFor="customer-company" className="block text-xs font-medium text-text-secondary mb-1">{zh ? '公司名稱' : 'Company'} *{mark('company')}</label>
                  <input type="text" id="customer-company" autoComplete="organization" name="company" value={formData.company} onChange={handleInputChange} aria-invalid={!!fieldErrors.company} aria-describedby={fieldErrors.company ? "customer-company-error" : undefined} className={`input ${fieldErrors.company ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20" : ""}`} required />
                  <FieldError id="customer-company-error" message={fieldErrors.company} />
                  {formData.registry
                    ? <p role="status" className="mt-1.5 text-xs text-text-secondary">{[formData.taxId, formData.registry.status, formData.address].filter(Boolean).join(' · ')}</p>
                    : <CompanyLookup query={/^\d{8}$/.test(formData.company.trim()) ? formData.company.trim() : formData.taxId.trim() || formData.company.trim()} onPick={pickCompany} language={language} />}
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="customer-jobTitle" className="block text-xs font-medium text-text-secondary mb-1">{t('contact.jobTitle', language)}{mark('jobTitle')}</label>
                  <input id="customer-jobTitle" name="jobTitle" autoComplete="organization-title" value={formData.jobTitle} onChange={handleInputChange} className="input" />
                </div>
                <div>
                  <label htmlFor="customer-email" className="block text-xs font-medium text-text-secondary mb-1">{t('modal.emailAddress', language)}{mark('email')}</label>
                  <input type="email" id="customer-email" autoComplete="email" name="email" value={formData.email} onChange={handleInputChange} aria-invalid={!!fieldErrors.email} aria-describedby={fieldErrors.email ? "customer-email-error" : undefined} className={`input ${fieldErrors.email ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20" : ""}`} />
                  <FieldError id="customer-email-error" message={fieldErrors.email} />
                </div>
                <div>
                  <label htmlFor="customer-phone" className="block text-xs font-medium text-text-secondary mb-1">{t('contact.phone', language)}{mark('phone')}</label>
                  <input type="tel" id="customer-phone" autoComplete="tel" name="phone" value={formData.phone} onChange={handleInputChange} className="input" />
                  {phoneChoices.length > 1 && <div className="mt-2 text-xs">
                    <p className="bg-marker-soft px-2 py-1">{zh ? '辨識到多支電話，請確認主要號碼' : 'Check the primary phone number'}</p>
                    {phoneChoices.map(phone => <button key={phone} type="button" className="btn btn-ghost btn-sm aria-pressed:font-semibold" aria-pressed={phone === formData.phone} onClick={() => setFormData(prev => ({ ...prev, phone }))}>{phone}</button>)}
                  </div>}
                </div>
        </div>
  </div>;

  return (
    <Modal drawer isOpen={isOpen} onClose={onClose} confirmClose={discard} title={t(isEditMode ? 'modal.editTitle' : 'modal.addTitle', language)}>
      <form onSubmit={handleSubmit} noValidate className="customer-form space-y-4">
        {duplicate && (
          <div role="alert" className="rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3 text-sm space-y-2">
            <p>{language === 'zh'
              ? `可能重複：已有「${duplicate.name}」（${duplicate.company}${duplicate.email ? `，${duplicate.email}` : ''}）。`
              : `Possible duplicate: "${duplicate.name}" (${duplicate.company}${duplicate.email ? `, ${duplicate.email}` : ''}) already exists.`}</p>
            <div className="flex flex-wrap gap-2">
              {onOpenExisting && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenExisting(duplicate.id)}>{language === 'zh' ? '開啟現有客戶' : 'Open existing customer'}</button>}
              <button type="button" className="btn btn-ghost btn-sm" onClick={e => { allowDuplicate.current = true; e.currentTarget.form?.requestSubmit(); }}>{language === 'zh' ? '仍要新增' : 'Add anyway'}</button>
            </div>
          </div>
        )}
        {!isEditMode && onScanCard && onPasteText && (
          <div>
            <div className="flex flex-wrap items-center border-b border-border">
              <span className="mr-auto py-3 text-sm font-semibold border-b-2 border-primary">{language === 'zh' ? '手動建立' : 'Manual entry'}</span>
              <button type="button" onClick={onScanCard} className="btn btn-ghost h-11 px-1.5 text-sm"><ContactRound className="w-4 h-4" aria-hidden="true" />{t('card.button', language)}</button>
              <button type="button" onClick={onPasteText} className="btn btn-ghost h-11 px-1.5 text-sm"><PasteIcon className="w-4 h-4" />{zh ? 'AI 智慧輸入' : 'AI capture'}</button>
            </div>

          </div>
        )}
        {fromAI && <p role="status" className="text-sm text-text-secondary">
          {zh ? '請核對 AI 帶入的資料，尤其是電話、日期與幣別。' : 'Review AI entries, especially phone numbers, dates and currency.'}
        </p>}
        {cardPhoto && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
            <img src={cardUrl} alt={t('card.photo', language)} className="max-h-48 sm:max-h-32 sm:max-w-[50%] w-auto self-start object-contain rounded-md border border-border" />
            <p className="text-sm text-text-secondary">{t(savesCard ? 'card.checkDrive' : 'card.check', language)}</p>
          </div>
        )}
        {customerToEdit ? <div>
          <div className="flex gap-3 items-center">
            <span className="workspace-avatar w-11 h-11" aria-hidden="true">{Array.from(formData.name || customerToEdit.name)[0]}</span>
            <div className="min-w-0 flex-1">
              <h3 className="text-xl font-semibold">{formData.name || customerToEdit.name}</h3>
              <p className="text-sm text-text-secondary">{[formData.company, formData.jobTitle].filter(Boolean).join(' · ')}</p>
            </div>
            <button type="button" onClick={openContact} className="btn btn-ghost btn-icon" aria-label={zh ? '編輯基本資料' : 'Edit contact details'}><Pencil size={17} /></button>
          </div>
          <div className="flex flex-wrap justify-between gap-2 mt-3 text-sm">
            <span className="font-medium">{dealSummary}</span>
            {since !== null && since >= 0 && <span className="text-text-secondary">{since ? (zh ? since + ' 天前聯絡' : 'Last contact ' + since + 'd ago') : (zh ? '今天聯絡' : 'Contacted today')}</span>}
          </div>
        </div> : contactFields}
        <section className="border-t border-border">
          <FollowUpSuggestion
            key={JSON.stringify([suggestionContext.id, suggestionContext.name, suggestionContext.company, status, dealValue, dealCurrency, formData.jobTitle, formData.competitors, formData.customerPainPoints, formData.products, nextAction, extra, suggestionContext.interactions.slice(0, 30).map(i => i.id)])}
            language={language} customer={suggestionContext} editing={isEditMode} apply={(action, append) => {
              if (append) {
                const task = { ...action, id: generateId() };
                setExtra(prev => [...prev, task]);
              } else {
                setFormData(prev => ({ ...prev, nextAction: action }));
                setFieldErrors(prev => ({ ...prev, description: undefined }));
              }
              setApplied(true);
            }} />
          {applied && <p role="status" className="text-sm text-text-secondary mt-2">{zh ? '已套用建議，儲存後生效。' : 'Suggestion applied. Save to confirm.'}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr),11rem] gap-x-6 gap-y-4 mt-3">
                <div>
                    <label htmlFor="customer-description" className="block text-xs font-medium text-text-secondary mb-1">{zh ? '跟進事項' : 'Follow-up'}{mark('nextAction')}</label>
                    <input type="text" id="customer-description" placeholder={zh ? '例如：寄送報價單' : 'Send a quote'} name="description" value={formData.nextAction.description} onChange={handleNextActionChange} className="input" aria-invalid={!!fieldErrors.description} aria-describedby={fieldErrors.description ? 'customer-description-error' : undefined} />
                    <FieldError id="customer-description-error" message={fieldErrors.description} />
                </div>
                <div>
                    <label htmlFor="customer-dueDate" className="block text-xs font-medium text-text-secondary mb-1">{zh ? '預計完成日期' : 'Due date'}</label>
                    <input type="date" id="customer-dueDate" name="dueDate" value={formData.nextAction.dueDate} onChange={handleNextActionChange} className="input" />
                </div>
            </div>
          <div className="flex flex-wrap gap-1 my-2">
            {[[today, zh ? '今天' : 'Today'], [addDays(today, 1), zh ? '明天' : 'Tomorrow'], [monday, zh ? '下週一' : 'Next Monday']].map(([date, label]) =>
              <button key={label} type="button" aria-pressed={nextAction.dueDate === date} className="btn btn-ghost btn-sm aria-pressed:bg-marker-soft" onClick={() => setFormData(prev => ({ ...prev, nextAction: { ...prev.nextAction, dueDate: date } }))}>{label}</button>)}
          </div>
          {extra.map((task, index) => (
            <div className="border-t border-border py-3 space-y-2" key={task.id}>
              <div className="flex items-center justify-between text-sm font-medium">
                {zh ? '另新增的待辦' : 'Additional task'} {index + 1}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setExtra(prev => prev.filter(a => a.id !== task.id)); setApplied(false); setError(''); }}>{zh ? '移除' : 'Remove'}</button>
              </div>
              <input className="input" id={'extra-' + task.id} aria-label={zh ? '新增的跟進事項' : 'Additional follow-up'} value={task.description} onChange={e => {
                const description = e.target.value;
                setExtra(prev => prev.map(a => a.id === task.id ? { ...a, description } : a));
                setError('');
              }} />
              <input type="date" className="input" aria-label={zh ? '新增的完成日期' : 'Additional due date'} value={task.dueDate} onChange={e => {
                const dueDate = e.target.value;
                setExtra(prev => prev.map(a => a.id === task.id ? { ...a, dueDate } : a));
              }} />
            </div>
          ))}
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
        </section>
        <details ref={dealSection} className="border-t border-border" open={isEditMode || prefill?.dealValue != null || !!prefill?.customerPainPoints?.length || !!prefill?.competitors?.length || (!!prefill?.status && prefill.status !== CustomerStatus.LEAD)}>
          <summary className="customer-section">
            <BriefcaseBusiness size={18} aria-hidden="true" />
            <span><span>{zh ? '商機資訊' : 'Deal details'}</span><small>{dealSummary}</small></span>
            <ChevronRight size={16} aria-hidden="true" />
          </summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <div><label htmlFor="customer-status" className="block text-xs font-medium text-text-secondary mb-1">{language === 'zh' ? '商機階段' : 'Deal stage'}</label><select id="customer-status" name="status" value={formData.status} onChange={handleInputChange} className="input">{Object.values(CustomerStatus).map(status => <option key={status} value={status}>{translateStatus(status, language)}</option>)}</select></div>
                <div>
                  <label htmlFor="customer-dealValue" className="block text-xs font-medium text-text-secondary mb-1">{language === 'zh' ? '預估交易金額' : 'Estimated deal value'}{mark('dealValue')}</label>
                  {/* Amount and its original currency sit together; the converted value is a hint below. */}
                  <div className="flex gap-2">
                    <input type="number" min="0" step="any" id="customer-dealValue" name="dealValue" placeholder="0.00" value={formData.dealValue} onChange={handleInputChange} aria-invalid={!!fieldErrors.dealValue} aria-describedby={fieldErrors.dealValue ? 'customer-dealValue-error' : undefined} className={`input flex-1 min-w-0 ${fieldErrors.dealValue ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/20' : ''}`} />
                    <select id="deal-currency" name="dealCurrency" aria-label={language === 'zh' ? '交易原幣' : 'Original currency'} className="input w-24 flex-shrink-0" value={formData.dealCurrency} onChange={handleInputChange}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>
                  </div>
                  {fromAI?.checkCurrency && dealCurrency === initial.dealCurrency && <p className="bg-marker-soft px-2 py-1 mt-1 text-xs">{zh ? '原文未指定幣別，請確認預設幣別。' : 'Currency not specified. Check the default.'}</p>}
                  <FieldError id="customer-dealValue-error" message={fieldErrors.dealValue} />
                  {formData.dealValue !== '' && !fieldErrors.dealValue && <p className="mt-1 text-xs text-text-secondary"><DealAmount also="all" customer={{ dealValue: Number(formData.dealValue), dealCurrency: formData.dealCurrency } as Customer} /></p>}
                </div>
        </div>

        <ProductFields rows={formData.products} onChange={products => setFormData(prev => ({ ...prev, products }))} currency={formData.dealCurrency} dealValue={formData.dealValue}
          onUseTotal={total => setFormData(prev => ({ ...prev, dealValue: String(total) }))} language={language} />
        <div className="space-y-4 mt-4">
          {renderDynamicList('customerPainPoints', 'customerPainPoints', 'modal.addPainPoint')}
          {renderDynamicList('competitors', 'knownCompetitors', 'modal.addCompetitor')}
        </div>
        </details>
        {isEditMode && <details ref={contactRef} className="border-t border-border">
          <summary className="customer-section">
            <ContactRound size={18} aria-hidden="true" />
            <span>{zh ? '基本資料' : 'Contact details'}<small>{[formData.email, formData.phone].filter(Boolean).join(' · ') || (zh ? '姓名、公司與聯絡方式' : 'Name, company and contact info')}</small></span>
            <ChevronRight size={16} aria-hidden="true" />
          </summary>
          {contactFields}
        </details>}

        {/* Optional details, collapsed unless the AI has just filled them in */}
        <details open={!!(fromAI?.address || fromAI?.taxId || fromAI?.keyContacts?.length)} className="group border-t border-border">
        <summary className="customer-section">
          <Building2 size={18} aria-hidden="true" />
          <span>{zh ? '更多資料' : 'More details'}<small>{moreCount ? (zh ? '已填寫 ' + moreCount + ' 項' : moreCount + ' entered') : (zh ? '統編、地址、其他聯絡人與備註' : 'Company ID, address, contacts and notes')}</small></span>
          <ChevronRight size={16} aria-hidden="true" />
        </summary>
        <div className="pb-4 space-y-6">
        <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            {(['taxId', 'address'] as const).map(key => (
                <div key={key} className={key === 'address' ? 'sm:col-span-2' : ''}>
                    <label htmlFor={`customer-${key}`} className="block text-xs font-medium text-text-secondary mb-1">{t(`contact.${key}`, language)}{mark(key)}</label>
                    <input type="text" inputMode={key === 'taxId' ? 'numeric' : undefined} id={`customer-${key}`} name={key} value={formData[key]} onChange={handleInputChange} className="input" />
                </div>
            ))}
        </div>
        <div>
            <h3 className="card-title">{t('keyContacts', language)}{mark('keyContacts')}</h3>
            <div className="space-y-3 mt-3">
            {formData.keyContacts.map((contact, index) => (
                <div key={contact.id} className="grid grid-cols-[1fr,1fr,auto] gap-4 items-end">
                    <div>
                        <label className="block text-xs font-medium text-text-secondary mb-1">{t('modal.contactName', language)}</label>
                        <input aria-label={`${t('modal.contactName', language)} ${index + 1}`} type="text" value={contact.name} onChange={e => handleContactChange(index, 'name', e.target.value)} className="input" />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-text-secondary mb-1">{t('modal.contactTitle', language)}</label>
                        <input aria-label={`${t('modal.contactTitle', language)} ${index + 1}`} type="text" value={contact.title} onChange={e => handleContactChange(index, 'title', e.target.value)} className="input" />
                    </div>
                    <div>
                        <button type="button" onClick={() => removeListItem('keyContacts', index)} className={`p-2 text-text-secondary hover:text-red-500 transition ${formData.keyContacts.length === 1 ? 'opacity-0 cursor-default' : ''}`} disabled={formData.keyContacts.length === 1} aria-label={t('modal.remove', language)}><TrashIcon className="w-5 h-5" /></button>
                    </div>
                </div>
            ))}
            </div>
            <button type="button" onClick={addContact} className="btn btn-ghost btn-sm mt-2 text-primary"><PlusIcon className="w-4 h-4" />{t('modal.addContact', language)}</button>
        </div>

        <label className="block text-sm font-medium">{zh ? '內部備註' : 'Internal note'}
          <textarea name="internalNote" rows={3} className="input mt-1" value={formData.internalNote} onChange={handleInputChange} />
        </label>
        </div>
        </details>

        {/* Actions */}
        <div className="form-actions">
            <button type="button" onClick={async () => { if (!discard || await confirm(discard, { danger: true, discard: true })) onClose(); }} className="btn btn-ghost shrink-0 hidden sm:inline-flex">{t('modal.cancel', language)}</button>
            <button type="submit" className="btn btn-primary flex-1 sm:flex-none">{isEditMode ? t('modal.saveChanges', language) : zh ? '儲存客戶' : 'Save customer'}</button>
        </div>
      </form>
    </Modal>
  );
};

export default AddCustomerModal;
