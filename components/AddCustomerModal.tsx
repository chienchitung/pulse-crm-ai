import { ProductFields, ProductRow, rowsMissingName, toProducts, toRows } from './ProductFields';
import React, { useState, useEffect, useRef } from 'react';
import { CURRENCIES, defaultDealCurrency, rememberDealCurrency } from '../lib/currency';
import { DealAmount } from './Currency';
import { ChevronRight } from 'lucide-react';
import Modal from './Modal';
import { FieldError } from './FieldError';
import { removeTodo, todoKey, todosOf, updateTodo } from '../lib/todos';
import { t, translateStatus } from '../localization';
import { Customer, CustomerStatus, NextAction } from '../types';
import { PlusIcon, TrashIcon, PasteIcon } from './icons';
import { ContactRound } from 'lucide-react';

import { generateId } from '../lib/ids';
import { RegisteredCompany, registryOf } from '../lib/companies';
import { CompanyLookup } from './CompanyLookup';
import { usePhotoUrl } from './CardScanModal';

type FieldErrors = Partial<Record<'name' | 'company' | 'email' | 'dealValue' | 'description', string>>;

interface AddCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Partial<Customer>, customerId?: string) => void;
  customerToEdit: Customer | null;
  /** Pre-filled values for a new customer (e.g. from smart capture). */
  prefill?: Partial<Customer> | null;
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
        jobTitle: '',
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

const AddCustomerModal: React.FC<AddCustomerModalProps> = ({ isOpen, onClose, onSave, customerToEdit, prefill, onScanCard, onPasteText, cardPhoto = null, savesCard = false, existing = [], onOpenExisting, language }) => {
  const [initial, setInitial] = useState(() => getInitialState(customerToEdit ?? prefill ?? null, language));
  const [formData, setFormData] = useState(initial);
  const formRef = useRef(formData);
  formRef.current = formData;
  const [error, setError] = useState('');
  const isEditMode = !!customerToEdit;
  const cardUrl = usePhotoUrl(cardPhoto);
  const count = (list?: unknown[]) => list?.length ?? 0;
  const detailCount = (c?: Partial<Customer> | null) => count(c?.keyContacts) + count(c?.customerPainPoints) + count(c?.competitors) + [c?.jobTitle, c?.taxId, c?.address].filter(Boolean).length;
  // What the AI filled in has to be seen before saving; when editing, the count is enough.
  const showDetails = !isEditMode && detailCount(prefill) > 0;

  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) {
        setError('');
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
    if (!first) return { nextAction: typed.description ? typed : undefined };
    const { nextAction, otherActions } = typed.description ? updateTodo(customerToEdit, todoKey(first), typed) : removeTodo(customerToEdit, todoKey(first));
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

    if (rowsMissingName(products)) { setError(t('products.needName', language)); return; }
    setError('');
    const finalData: Partial<Customer> = {
        dealCurrency, status, name: name.trim(), company: company.trim(), email: email.trim(),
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
      if (dup) { setDuplicate(dup); return; }
    }
    onSave(finalData, customerToEdit?.id);
  };

  const renderDynamicList = (listName: 'customerPainPoints' | 'competitors', labelKey: string, addActionKey: string) => (
    <div>
        <label className="block text-xs font-medium text-text-secondary mb-1">{t(labelKey, language)}</label>
        <div className="space-y-2">
            {formData[listName].map((item, index) => (
                <div key={index} className="flex items-center gap-2">
                    <textarea
                        aria-label={`${t(labelKey, language)} ${index + 1}`}
                        value={item}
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


  return (
    <Modal drawer isOpen={isOpen} onClose={onClose} confirmClose={formData !== initial || (!isEditMode && prefill?.name) ? t('modal.discard', language) : undefined} title={t(isEditMode ? 'modal.editTitle' : 'modal.addTitle', language)}>
      <form onSubmit={handleSubmit} noValidate className="space-y-6">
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
            <div className="flex flex-wrap gap-x-2 items-center border-b border-border">
              <span className="px-2 py-3 text-sm font-semibold border-b-2 border-primary">{language === 'zh' ? '手動輸入' : 'Manual entry'}</span>
              <button type="button" onClick={onScanCard} className="btn btn-ghost h-11"><ContactRound className="w-4 h-4" aria-hidden="true" />{t('card.button', language)}</button>
              <button type="button" onClick={onPasteText} className="btn btn-ghost h-11"><PasteIcon className="w-4 h-4" />{t('capture.button', language)}</button>
            </div>
            <p className="mt-2 text-xs text-text-secondary">{t('modal.aiFill', language)}</p>
          </div>
        )}
        {cardPhoto && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
            <img src={cardUrl} alt={t('card.photo', language)} className="max-h-48 sm:max-h-32 sm:max-w-[50%] w-auto self-start object-contain rounded-md border border-border" />
            <p className="text-sm text-text-secondary">{t(savesCard ? 'card.checkDrive' : 'card.check', language)}</p>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 items-start">
                <div>
                  <label htmlFor="customer-name" className="block text-xs font-medium text-text-secondary mb-1">{t('modal.fullName', language)} *</label>
                  <input type="text" id="customer-name" name="name" value={formData.name} onChange={handleInputChange} aria-invalid={!!fieldErrors.name} aria-describedby={fieldErrors.name ? "customer-name-error" : undefined} className={`input ${fieldErrors.name ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20" : ""}`} required autoFocus />
                  <FieldError id="customer-name-error" message={fieldErrors.name} />
                </div>
                <div>
                  <label htmlFor="customer-company" className="block text-xs font-medium text-text-secondary mb-1">{t('modal.company', language)} *</label>
                  <input type="text" id="customer-company" name="company" value={formData.company} onChange={handleInputChange} aria-invalid={!!fieldErrors.company} aria-describedby={fieldErrors.company ? "customer-company-error" : undefined} className={`input ${fieldErrors.company ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20" : ""}`} required />
                  <FieldError id="customer-company-error" message={fieldErrors.company} />
                  {formData.registry
                    ? <p role="status" className="mt-1.5 text-xs text-text-secondary">{[formData.taxId, formData.registry.status, formData.address].filter(Boolean).join(' · ')}</p>
                    : <CompanyLookup query={/^\d{8}$/.test(formData.company.trim()) ? formData.company.trim() : formData.taxId.trim() || formData.company.trim()} onPick={pickCompany} language={language} />}
                </div>
                <div>
                  <label htmlFor="customer-email" className="block text-xs font-medium text-text-secondary mb-1">{t('modal.emailAddress', language)}</label>
                  <input type="email" id="customer-email" name="email" value={formData.email} onChange={handleInputChange} aria-invalid={!!fieldErrors.email} aria-describedby={fieldErrors.email ? "customer-email-error" : undefined} className={`input ${fieldErrors.email ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20" : ""}`} />
                  <FieldError id="customer-email-error" message={fieldErrors.email} />
                </div>
                <div>
                  <label htmlFor="customer-phone" className="block text-xs font-medium text-text-secondary mb-1">{t('contact.phone', language)}</label>
                  <input type="tel" id="customer-phone" name="phone" value={formData.phone} onChange={handleInputChange} className="input" />
                </div>
        </div>
        <details className="group border-t border-border" open={isEditMode || prefill?.dealValue != null || !!prefill?.nextAction || (!!prefill?.status && prefill.status !== CustomerStatus.LEAD)}>
          <summary className="cursor-pointer list-none flex items-center gap-2 py-3 text-sm font-semibold">
            <ChevronRight className="w-4 h-4 group-open:rotate-90" aria-hidden="true" />
            {language === 'zh' ? '商機與跟進' : 'Deal and follow-up'}
          </summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <div><label htmlFor="customer-status" className="block text-xs font-medium text-text-secondary mb-1">{language === 'zh' ? '商機階段' : 'Deal stage'}</label><select id="customer-status" name="status" value={formData.status} onChange={handleInputChange} className="input">{Object.values(CustomerStatus).map(status => <option key={status} value={status}>{translateStatus(status, language)}</option>)}</select></div>
                <div>
                  <label htmlFor="customer-dealValue" className="block text-xs font-medium text-text-secondary mb-1">{language === 'zh' ? '交易金額' : 'Deal amount'}</label>
                  {/* Amount and its original currency sit together; the converted value is a hint below. */}
                  <div className="flex gap-2">
                    <input type="number" min="0" step="any" id="customer-dealValue" name="dealValue" placeholder="0.00" value={formData.dealValue} onChange={handleInputChange} aria-invalid={!!fieldErrors.dealValue} aria-describedby={fieldErrors.dealValue ? 'customer-dealValue-error' : undefined} className={`input flex-1 min-w-0 ${fieldErrors.dealValue ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/20' : ''}`} />
                    <select id="deal-currency" name="dealCurrency" aria-label={language === 'zh' ? '交易原幣' : 'Original currency'} className="input w-24 flex-shrink-0" value={formData.dealCurrency} onChange={handleInputChange}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>
                  </div>
                  <FieldError id="customer-dealValue-error" message={fieldErrors.dealValue} />
                  {formData.dealValue !== '' && !fieldErrors.dealValue && <p className="mt-1 text-xs text-text-secondary"><DealAmount also="all" customer={{ dealValue: Number(formData.dealValue), dealCurrency: formData.dealCurrency } as Customer} /></p>}
                </div>
        </div>

        <div>
            <h3 className="card-title">{t('todo.title', language)}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr),11rem] gap-x-6 gap-y-4 mt-3">
                <div>
                    <label htmlFor="customer-description" className="block text-xs font-medium text-text-secondary mb-1">{t('modal.nextActionDesc', language)}</label>
                    <input type="text" id="customer-description" name="description" value={formData.nextAction.description} onChange={handleNextActionChange} className="input" aria-invalid={!!fieldErrors.description} aria-describedby={fieldErrors.description ? 'customer-description-error' : undefined} />
                    <FieldError id="customer-description-error" message={fieldErrors.description} />
                </div>
                <div>
                    <label htmlFor="customer-dueDate" className="block text-xs font-medium text-text-secondary mb-1">{t('modal.nextActionDueDate', language)}</label>
                    <input type="date" id="customer-dueDate" name="dueDate" value={formData.nextAction.dueDate} onChange={handleNextActionChange} className="input" />
                </div>
            </div>
        </div>

        <ProductFields rows={formData.products} onChange={products => setFormData(prev => ({ ...prev, products }))} currency={formData.dealCurrency} dealValue={formData.dealValue}
          onUseTotal={total => setFormData(prev => ({ ...prev, dealValue: String(total) }))} language={language} />
        </details>
        {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}

        {/* Optional details, collapsed unless the AI has just filled them in */}
        <details open={showDetails} className="group border-t border-border">
        <summary className="cursor-pointer select-none py-3 text-sm font-medium text-text-primary list-none flex items-center gap-2 hover:bg-secondary/50 rounded-lg">
            <ChevronRight className="w-4 h-4 transition-transform group-open:rotate-90 text-text-secondary" />{t('detailsMore', language)}
            {detailCount(customerToEdit) > 0 && <span className="text-text-secondary font-normal tabular-nums">{detailCount(customerToEdit)}</span>}
        </summary>
        <div className="pb-4 space-y-6">
        <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            {(['jobTitle', 'taxId', 'address'] as const).map(key => (
                <div key={key} className={key === 'address' ? 'sm:col-span-2' : ''}>
                    <label htmlFor={`customer-${key}`} className="block text-xs font-medium text-text-secondary mb-1">{t(`contact.${key}`, language)}</label>
                    <input type="text" inputMode={key === 'taxId' ? 'numeric' : undefined} id={`customer-${key}`} name={key} value={formData[key]} onChange={handleInputChange} className="input" />
                </div>
            ))}
        </div>
        <div>
            <h3 className="card-title">{t('keyContacts', language)}</h3>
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

        {/* Intelligence (Full Width) */}
        <div className="pt-4">
            <h3 className="card-title">{t('customerPainPoints', language)} &amp; {t('knownCompetitors', language)}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-3">
                {renderDynamicList('customerPainPoints', 'customerPainPoints', 'modal.addPainPoint')}
                {renderDynamicList('competitors', 'knownCompetitors', 'modal.addCompetitor')}
            </div>
        </div>
        </div>
        </details>

        {/* Actions */}
        <div className="form-actions">
            <button type="button" onClick={onClose} className="btn btn-secondary">{t('modal.cancel', language)}</button>
            <button type="submit" className="btn btn-primary">{t(isEditMode ? 'modal.saveChanges' : 'modal.addCustomer', language)}</button>
        </div>
      </form>
    </Modal>
  );
};

export default AddCustomerModal;
