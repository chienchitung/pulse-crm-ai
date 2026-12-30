import React from 'react';
import { Customer, KeyContact } from '../../types';
import { t } from '../../localization';
import { formatMoney } from '../../lib/currency';
import { formatDate } from '../../lib/format';

export const KeyContactsCard: React.FC<{ contacts?: KeyContact[], language: 'en' | 'zh' }> = ({ contacts, language }) => (
    <section className="part">
        <h3 className="card-title mb-2">{t('keyContacts', language)}</h3>
        {contacts && contacts.length > 0 ? (
            <ul className="space-y-2">
                {contacts.map(contact => (
                    <li key={contact.id} className="text-sm flex items-baseline gap-2">
                        <span className="font-medium text-text-primary">{contact.name}</span>
                        <span className="text-text-secondary text-xs">{contact.title}</span>
                    </li>
                ))}
            </ul>
        ) : (
            <p className="text-text-secondary text-sm">{t('noContacts', language)}</p>
        )}
    </section>
);

export const CustomerProfileCard: React.FC<{customer: Customer, language: 'en' | 'zh'}> = ({ customer, language }) => (
    <section className="part">
        <h3 className="card-title mb-3">{t('detail.background', language)}</h3>
        <div className="space-y-4">
            {customer.internalNote && <div>
                <h4 className="text-xs font-medium text-text-secondary mb-1">{language === 'zh' ? '內部備註' : 'Internal note'}</h4>
                <p className="text-sm whitespace-pre-wrap">{customer.internalNote}</p>
            </div>}
             <div>
                <h4 className="text-xs font-medium text-text-secondary mb-1">{t('knownCompetitors', language)}</h4>
                <p className="text-sm text-text-primary">{customer.competitors?.join(', ') || t('notAvailable', language)}</p>
            </div>
            <div>
                <h4 className="text-xs font-medium text-text-secondary mb-1">{t('customerPainPoints', language)}</h4>
                {customer.customerPainPoints && customer.customerPainPoints.length > 0 ? (
                    <ul className="list-disc list-inside space-y-1">
                       {customer.customerPainPoints.map((point, index) => (
                           <li key={index} className="text-sm text-text-primary">{point}</li>
                       ))}
                    </ul>
                ) : (
                    <p className="text-sm text-text-primary">{t('notAvailable', language)}</p>
                )}
            </div>
        </div>
    </section>
);

/** Details about the company, and the business card. Left out while there are none. */
export const ContactCard: React.FC<{ customer: Customer; language: 'en' | 'zh' }> = ({ customer: { taxId, address, registry, card }, language }) => {
    const rows = ([
        ['taxId', taxId],
        ['address', address && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 decoration-border">{address}</a>],
        ['status', registry?.status],
        ['capital', registry?.capital && formatMoney(registry.capital, 'TWD')],
        ['representative', registry?.representative],
        ['foundedOn', registry?.foundedOn && formatDate(registry.foundedOn, language)],
        ['card', card && <a href={card.link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 decoration-border">{t('card.view', language)}</a>],
    ] as const).filter(([, value]) => value);
    if (!rows.length) return null;
    return (
        <section className="part">
            <h3 className="card-title mb-3">{t('contact.title', language)}</h3>
            <dl className="space-y-2 text-sm">
                {rows.map(([key, value]) => (
                    <div key={key} className="grid grid-cols-[5.5rem,minmax(0,1fr)] gap-3"><dt className="text-text-secondary">{t(`contact.${key}`, language)}</dt><dd className="break-words">{value}</dd></div>
                ))}
            </dl>
            {registry && <p className="mt-3 text-xs text-text-secondary">{t('registry.source', language)}</p>}
        </section>
    );
};
