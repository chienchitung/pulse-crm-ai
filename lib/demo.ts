import { Customer } from '../types';

/** Examples that earlier versions put in the list. They can still be removed in one step. */
export const isDemoCustomer = (c: Customer) => c.id.startsWith('demo-');
