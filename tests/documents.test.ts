import { describe, it, expect } from 'vitest';
import { Customer, CustomerStatus, InteractionType } from '../types';
import { DocumentAnalysis, cleanAnalysis, hasCounterparty, applyDocument, documentLogText, matchCustomer, prefillFromDocument, proposeChanges } from '../lib/documentAgent';

// ---------- document agent logic ----------

const TODAY = '2026-11-15';
const amy: Customer = {
  id: 'c1', name: 'Amy Lin', company: 'Acme Co., Ltd.', email: 'amy@acme.com', status: CustomerStatus.PROSPECT,
  lastContact: '2026-11-01', interactions: [], dealValue: 30000, dealCurrency: 'USD', customerPainPoints: ['Manual quoting'], competitors: ['Zoho'],
};
const bob: Customer = { id: 'c2', name: 'Bob Wu', company: '台灣電子股份有限公司', email: 'bob@twe.com.tw', status: CustomerStatus.LEAD, lastContact: '2026-10-01', interactions: [] };

const po: DocumentAnalysis = {
  documentType: 'purchase_order', title: 'PO-2026-118', summary: 'Acme orders 40 licenses for USD 48,000, delivery by 2026-12-01.',
  counterpartyName: 'Amy Lin', counterpartyCompany: 'ACME Co Ltd', counterpartyEmail: 'AMY@acme.com', matchedCustomerId: '',
  amount: 48000, currency: 'usd', suggestedStatus: CustomerStatus.CLOSED_WON,
  nextActionDescription: 'Send contract for signature', nextActionDueDate: '2026-11-18',
  newPainPoints: ['manual quoting', 'Slow approvals'], newCompetitors: ['Zoho', 'HubSpot'], watchItems: ['Net 60 payment terms'],
};

describe('matchCustomer', () => {
  it('prefers an exact email, then the model, then a unique company name', () => {
    expect(matchCustomer(po, [amy, bob])).toEqual({ customerId: 'c1', reason: 'email' });
    expect(matchCustomer({ ...po, counterpartyEmail: '', matchedCustomerId: 'c2' }, [amy, bob])).toEqual({ customerId: 'c2', reason: 'ai' });
    expect(matchCustomer({ ...po, counterpartyEmail: '' }, [amy, bob])).toEqual({ customerId: 'c1', reason: 'company' });
    expect(matchCustomer({ ...po, counterpartyEmail: '', counterpartyCompany: '台灣電子' }, [amy, bob])).toEqual({ customerId: 'c2', reason: 'company' });
  });

  it('ignores ids the model made up and returns null when nothing matches', () => {
    expect(matchCustomer({ ...po, counterpartyEmail: 'x@y.com', counterpartyCompany: 'Other', matchedCustomerId: 'nope' }, [amy, bob])).toBeNull();
  });
});

describe('proposeChanges / applyDocument', () => {
  it('proposes only real changes: new amount, a forward stage move, next action, new items', () => {
    const changes = proposeChanges(amy, po, TODAY);
    expect(changes.map(c => c.key)).toEqual(['dealValue', 'status', 'nextAction', 'painPoints', 'competitors']);
    expect(changes.find(c => c.key === 'dealValue')).toEqual({ key: 'dealValue', from: 'USD 30,000', to: 'USD 48,000' });
    expect(changes.find(c => c.key === 'painPoints')?.to).toBe('Slow approvals');
    expect(changes.find(c => c.key === 'competitors')?.to).toBe('HubSpot');
  });

  it('never moves a deal backwards or to Closed (Lost), and fixes past due dates', () => {
    const won = { ...amy, status: CustomerStatus.NEGOTIATION };
    expect(proposeChanges(won, { ...po, suggestedStatus: CustomerStatus.PROSPECT }, TODAY).some(c => c.key === 'status')).toBe(false);
    expect(proposeChanges(won, { ...po, suggestedStatus: CustomerStatus.CLOSED_LOST }, TODAY).some(c => c.key === 'status')).toBe(false);
    expect(proposeChanges(amy, { ...po, nextActionDueDate: '2020-01-01' }, TODAY).find(c => c.key === 'nextAction')?.to).toContain(TODAY);
  });

  it('applies only the selected changes and always logs the document', () => {
    const log = documentLogText(po, 'po.pdf', 'Purchase order', 'Check');
    expect(log).toBe('Purchase order「PO-2026-118」(po.pdf): Acme orders 40 licenses for USD 48,000, delivery by 2026-12-01.\nCheck: Net 60 payment terms');
    const out = applyDocument(amy, po, ['dealValue', 'status'], log, TODAY);
    expect(out.dealValue).toBe(48000);
    expect(out.dealCurrency).toBe('USD');
    expect(out.status).toBe(CustomerStatus.CLOSED_WON);
    expect(out.statusHistory?.at(-1)).toEqual({ status: CustomerStatus.CLOSED_WON, date: TODAY });
    expect(out.closedReason).toBe('PO-2026-118');
    expect(out.nextAction).toBeUndefined();
    expect(out.customerPainPoints).toEqual(['Manual quoting']);
    expect(out.interactions[0]).toMatchObject({ type: InteractionType.NOTE, date: TODAY, summary: log });
    expect(out.lastContact).toBe(TODAY);
    expect(amy.interactions).toHaveLength(0); // input untouched
  });

  it('builds a new-customer prefill from an unknown sender', () => {
    expect(prefillFromDocument({ ...po, counterpartyEmail: 'new@x.com' }, TODAY)).toMatchObject({
      name: 'Amy Lin', company: 'ACME Co Ltd', email: 'new@x.com', dealValue: 48000, dealCurrency: 'USD',
      nextAction: { description: 'Send contract for signature', dueDate: '2026-11-18' },
    });
  });
});

describe('cleanAnalysis', () => {
  it('blanks placeholders the model writes for unknown fields', () => {
    const paper = cleanAnalysis({ ...po, documentType: 'other', counterpartyName: '不適用', counterpartyCompany: 'N/A', counterpartyEmail: ' n/a ', matchedCustomerId: 'none', watchItems: ['無', 'Net 60'], newPainPoints: ['-'] });
    expect([paper.counterpartyName, paper.counterpartyCompany, paper.counterpartyEmail, paper.matchedCustomerId]).toEqual(['', '', '', '']);
    expect(paper.watchItems).toEqual(['Net 60']);
    expect(paper.newPainPoints).toEqual([]);
    expect(hasCounterparty(paper)).toBe(false);
    expect(hasCounterparty(cleanAnalysis(po))).toBe(true);
  });
});
