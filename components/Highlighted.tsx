import React from 'react';
import { searchTerms, splitByTerms } from '../lib/customerSearch';

/** Text with the searched words marked. */
export const Highlighted: React.FC<{ text: string; query: string }> = ({ text, query }) => (
  <>{splitByTerms(text, searchTerms(query)).map((piece, i) => (piece.match ? <mark key={i} className="found-word">{piece.text}</mark> : piece.text))}</>
);
