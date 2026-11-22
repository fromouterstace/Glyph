import type { QueryClient } from '@tanstack/react-query';
import {
  getListCompaniesQueryKey,
  getListContactsQueryKey,
  getListCrmRecordsQueryKey,
  type CrmLeadInput,
  type CrmStage,
} from '@workspace/api-client-react';

export const MAX_CSV_BYTES = 200_000;
export const MAX_CSV_RECORDS = 500;
export const TEMPLATE_URL = `${import.meta.env.BASE_URL}glyph-leads-template.csv`;

export type LeadDraft = {
  firstName: string;
  lastName: string;
  email: string;
  stage: CrmStage | null;
  notes: string;
};

export const EMPTY_LEAD: LeadDraft = {
  firstName: '',
  lastName: '',
  email: '',
  stage: null,
  notes: '',
};

export function leadError(d: LeadDraft): string | null {
  const email = d.email.trim();
  if (!email) return 'Email is required.';
  if (email.length > 254) return 'Email is limited to 254 characters.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return 'Enter a full email address, like name@company.com.';
  if (d.firstName.length > 200 || d.lastName.length > 200)
    return 'Names are limited to 200 characters each.';
  if (d.notes.length > 10000) return 'Notes are limited to 10,000 characters.';
  return null;
}

export const leadInput = (d: LeadDraft): CrmLeadInput => ({
  firstName: d.firstName.trim(),
  lastName: d.lastName.trim(),
  email: d.email.trim(),
  stage: d.stage,
  notes: d.notes,
});

/** Leads, Contacts and Companies all change when a lead is written. */
export function invalidateLeadQueries(qc: QueryClient) {
  for (const key of [
    getListCrmRecordsQueryKey()[0],
    getListContactsQueryKey()[0],
    getListCompaniesQueryKey()[0],
  ]) {
    void qc.invalidateQueries({ queryKey: [key] });
  }
}

function readBytes(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    r.readAsArrayBuffer(file);
  });
}

/** Reads a file as strict UTF-8; invalid byte sequences reject instead of becoming U+FFFD. */
export async function readFileText(file: Blob): Promise<string> {
  const bytes = await readBytes(file);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function fileProblem(file: File): string | null {
  if (!file.size) return 'This file is empty.';
  if (file.size > MAX_CSV_BYTES)
    return `This file is ${file.size.toLocaleString()} bytes; the limit is 200,000.`;
  if (!/\.csv$/i.test(file.name) && file.type && !/csv|text/.test(file.type))
    return 'Choose a .csv file saved as UTF-8.';
  return null;
}
