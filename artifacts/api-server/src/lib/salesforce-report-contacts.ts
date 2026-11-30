import { z } from 'zod';
import { normalizeLead } from './crm-lead-validation';
import {
  describedSalesforceObject,
  selectSalesforceFields,
  withSalesforceRead,
} from './salesforce-field-metadata';
import { salesforceRequest, SalesforceError } from './salesforce-provider';
import {
  SalesforceTextError,
  collectSafeValue,
} from './salesforce-text-safety';

const contactSchema = z.object({
  Id: z.string().regex(/^003[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/),
  FirstName: z.string().nullable(),
  LastName: z.string(),
  Email: z.string().nullable(),
  HasOptedOutOfEmail: z.boolean(),
  Account: z.object({ Name: z.string() }).nullable(),
});
const baseFields = [
  'Id',
  'FirstName',
  'LastName',
  'Email',
  'HasOptedOutOfEmail',
];
export async function selectedSalesforceContacts(
  ids: string[],
  organizationId: string,
  extraNames: string[] = [],
  allowIneligible = false,
) {
  if (
    !ids.length ||
    ids.length > 50 ||
    new Set(ids.map((id) => id.slice(0, 15))).size !== ids.length ||
    ids.some((id) => !/^003[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(id))
  )
    throw new SalesforceError('invalid_contact_selection');
  return withSalesforceRead(async () => {
    const description = await describedSalesforceObject('Contact');
    selectSalesforceFields(description.fields, ['AccountId']);
    selectSalesforceFields(
      (await describedSalesforceObject('Account')).fields,
      ['Name'],
    );
    const fields = selectSalesforceFields(description.fields, [
      ...baseFields,
      ...extraNames.filter((name) => name.toLowerCase() !== 'company'),
    ]);
    const result = await salesforceRequest(
      `/services/data/v66.0/query?q=${encodeURIComponent(
        `SELECT ${[...new Set([...fields, 'Account.Name'])].join(', ')} FROM Contact WHERE Id IN (${ids.map((id) => `'${id}'`).join(',')}) LIMIT 50`,
      )}`,
    );
    if (
      !result.records ||
      result.done !== true ||
      result.records.length !== ids.length
    )
      throw new SalesforceError('selected_contact_missing');
    const expected = new Set(ids.map((id) => id.slice(0, 15)));
    const unsafe: string[] = [];
    const contacts = result.records.map((value) => {
      const record = contactSchema.parse(value);
      if (!expected.delete(record.Id.slice(0, 15)))
        throw new SalesforceError('selected_contact_missing');
      const contact = {
        id: record.Id,
        firstName: record.FirstName ?? '',
        lastName: record.LastName,
        email: (record.Email ?? '').trim().toLowerCase(),
        company: record.Account?.Name ?? '',
        disabledReason: record.HasOptedOutOfEmail
          ? 'Contact has opted out of email.'
          : (null as string | null),
        salesforceFields: Object.fromEntries(
          extraNames.map((name) => {
            if (name.toLowerCase() === 'company')
              return ['company', record.Account?.Name ?? null];
            const actual = fields.find(
              (field) => field.toLowerCase() === name.toLowerCase(),
            )!;
            if (!Object.hasOwn(value, actual))
              throw new SalesforceError('field_value_missing');
            return [
              actual.toLowerCase(),
              collectSafeValue(
                value[actual],
                record.Account?.Name ||
                  [record.FirstName, record.LastName].filter(Boolean).join(' '),
                actual,
                unsafe,
              ),
            ];
          }),
        ),
      };
      try {
        Object.assign(
          contact,
          normalizeLead({
            firstName: contact.firstName,
            lastName: contact.lastName,
            email: contact.email,
            stage: null,
            notes: '',
          }),
        );
        if (/["\\]/.test(contact.email)) throw new Error('Unsafe address');
      } catch {
        contact.disabledReason =
          'Contact does not have a usable name or email address.';
      }
      return contact;
    });
    if (unsafe.length) throw new SalesforceTextError(unsafe);
    if (!allowIneligible && contacts.some((contact) => contact.disabledReason))
      throw new SalesforceError('selected_contact_ineligible');
    return contacts;
  }, organizationId);
}
