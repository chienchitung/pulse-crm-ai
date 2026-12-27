import { Customer, Interaction } from '../types';
import { todosOf } from './todos';

export interface CustomerHit { customer: Customer; /** Where the words were found, when the name and company do not show it. */ found?: string }
export interface RecordHit { customer: Customer; interaction: Interaction; found: string }

export const searchTerms = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** The words around the first match, on one line. */
const excerpt = (text: string, term: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  const at = Math.max(0, line.toLowerCase().indexOf(term));
  const from = Math.max(0, at - 12);
  return `${from ? '…' : ''}${line.slice(from, at + 60)}${line.length > at + 60 ? '…' : ''}`;
};

/** Customers by name or company first, then by contact details, products, meetings and next step. Without words: the latest contacted. */
export const searchCustomers = (customers: Customer[], query: string, limit = 20): CustomerHit[] => {
  const terms = searchTerms(query);
  if (!terms.length) return [...customers].sort((a, b) => b.lastContact.localeCompare(a.lastContact)).slice(0, 6).map(customer => ({ customer }));
  const direct: CustomerHit[] = [];
  const inside: CustomerHit[] = [];
  for (const customer of customers) {
    const names = `${customer.name} ${customer.company}`.toLowerCase();
    const details = [
      customer.email, customer.phone, customer.jobTitle, customer.taxId, ...(customer.keyContacts ?? []).flatMap(k => [k.name, k.title]), ...(customer.products ?? []).map(p => p.name),
      ...(customer.meetings ?? []).map(m => m.title), ...todosOf(customer).map(a => a.description),
    ].filter((d): d is string => !!d);
    const missing = terms.filter(term => !names.includes(term));
    if (!missing.length) { direct.push({ customer }); continue; }
    if (!missing.every(term => details.some(d => d.toLowerCase().includes(term)))) continue;
    inside.push({ customer, found: excerpt(details.find(d => d.toLowerCase().includes(missing[0]))!, missing[0]) });
  }
  return [...direct, ...inside].slice(0, limit);
};

/** Every log entry with the words in it, the latest first. Some of the words may be the customer's name or company. */
export const searchRecords = (customers: Customer[], query: string): RecordHit[] => {
  const terms = searchTerms(query);
  return customers.flatMap(customer => {
    const names = `${customer.name} ${customer.company}`.toLowerCase();
    return customer.interactions.flatMap(interaction => {
      // What a summary left out can still be found.
      const text = [interaction.summary, interaction.original].filter(Boolean).join('\n');
      const inSummary = terms.filter(term => text.toLowerCase().includes(term));
      if (!inSummary.length || !terms.every(term => inSummary.includes(term) || names.includes(term))) return [];
      return [{ customer, interaction, found: excerpt(text, inSummary[0]) }];
    });
  }).sort((a, b) => b.interaction.date.localeCompare(a.interaction.date));
};

/** The text in pieces, telling which ones are searched words. */
export const splitByTerms = (text: string, terms: string[]): { text: string; match: boolean }[] => {
  if (!terms.length) return [{ text, match: false }];
  const pattern = [...terms].sort((a, b) => b.length - a.length).map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.split(new RegExp(`(${pattern})`, 'gi')).map((piece, i) => ({ text: piece, match: i % 2 === 1 })).filter(piece => piece.text);
};
