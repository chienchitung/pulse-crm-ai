import type { Customer } from '../types';
import { apiJson } from './api';

/** An entry in Taiwan's company register, as our server returns it. */
export interface RegisteredCompany {
  taxId: string; name: string; status: string; address: string;
  representative?: string; capital?: number; foundedOn?: string;
}

/** By 8-digit number, or by part of the registered name. */
export const findCompanies = async (query: string): Promise<RegisteredCompany[]> =>
  (await apiJson<{ companies: RegisteredCompany[] }>(`/api/company?q=${encodeURIComponent(query.trim())}`)).companies;

/** What the customer record keeps of it. */
export const registryOf = ({ status, representative, capital, foundedOn }: RegisteredCompany): NonNullable<Customer['registry']> =>
  JSON.parse(JSON.stringify({ status, representative, capital, foundedOn }));
