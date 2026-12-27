import React from 'react';

/** Why a field was not accepted, right under it. The field names it in aria-describedby. */
export const FieldError: React.FC<{ id: string; message?: string }> = ({ id, message }) =>
  message ? <p id={id} role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-400">{message}</p> : null;
