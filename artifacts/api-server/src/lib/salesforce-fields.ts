import { z } from 'zod';
import {
  salesforceRequest,
  SalesforceError,
  readSalesforceResource,
} from './salesforce-provider';
import {
  describedSalesforceObject,
  withSalesforceRead,
  selectSalesforceFields,
  sfName,
  sfId,
  formatSalesforceValue,
} from './salesforce-field-metadata';
import type { SalesforceRecordSelection } from '@workspace/api-zod';

export async function listSalesforceObjects() {
  return withSalesforceRead(async (organizationId) => {
    const data = z
      .object({
        sobjects: z
          .array(
            z.object({
              name: z.string().regex(sfName),
              label: z.string(),
              queryable: z.boolean(),
              deprecatedAndHidden: z.boolean().optional(),
            }),
          )
          .max(20000),
      })
      .parse(await readSalesforceResource('/services/data/v66.0/sobjects'));
    return {
      organizationId,
      objects: data.sobjects
        .filter((object) => object.queryable && !object.deprecatedAndHidden)
        .map(({ name, label }) => ({ name, label })),
    };
  });
}
export async function listSalesforceFields(objectName: string) {
  return withSalesforceRead(async (organizationId) => {
    const object = await describedSalesforceObject(objectName);
    return {
      organizationId,
      objectName,
      fields: object.fields.map((field) => ({
        name: field.name,
        label: field.label,
        type: field.type,
        custom: field.custom === true,
        token: `{{${objectName}.${field.name}}}`,
      })),
    };
  });
}
function literal(value: string) {
  if (/\p{Cc}/u.test(value)) throw new SalesforceError('invalid_search');
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
}
function recordLabel(
  record: Record<string, unknown>,
  nameField: string,
  emailField?: string,
) {
  const name = formatSalesforceValue(record[nameField]);
  const email = emailField ? formatSalesforceValue(record[emailField]) : null;
  if (name && !/^(null|undefined)$/i.test(name))
    return email ? `${name} · ${email}` : name;
  return email ?? String(record.Id);
}
function recordSearchTerms(search: string, fields: string[], after?: string) {
  const terms: string[] = [];
  const value = literal(search.trim());
  if (value) {
    if (sfId.test(search)) terms.push(`Id = '${search}'`);
    else if (fields.length)
      terms.push(
        `(${fields.map((field) => `${field} LIKE '%${value}%'`).join(' OR ')})`,
      );
    else throw new SalesforceError('search_requires_record_id');
  }
  if (after) terms.push(`Id > '${after}'`);
  return terms;
}

export async function listSalesforceRecords(
  objectName: string,
  search = '',
  after?: string,
) {
  if (search.length > 100 || (after && !sfId.test(after)))
    throw new SalesforceError('invalid_search');
  return withSalesforceRead(async (organizationId) => {
    const object = await describedSalesforceObject(objectName);
    const nameField =
      object.fields.find((field) => field.nameField)?.name ?? 'Id';
    const emailField = object.fields.find(
      (field) => field.type === 'email',
    )?.name;
    const searchFields = object.fields
      .filter(
        (field) =>
          field.filterable && (field.nameField || field.type === 'email'),
      )
      .map((field) => field.name);
    const terms = recordSearchTerms(search, searchFields, after);
    const query = `SELECT ${[...new Set(['Id', nameField, ...(emailField ? [emailField] : [])])].join(',')} FROM ${objectName}${terms.length ? ` WHERE ${terms.join(' AND ')}` : ''} ORDER BY Id ASC LIMIT 26`;
    const result = await salesforceRequest(
      `/services/data/v66.0/query?q=${encodeURIComponent(query)}`,
    );
    if (!result.records || result.done !== true || result.records.length > 26)
      throw new SalesforceError('incomplete_record_page');
    const records = result.records.map((record) => {
      if (typeof record.Id !== 'string' || !sfId.test(record.Id))
        throw new SalesforceError('invalid_record_result');
      return {
        id: record.Id,
        label: recordLabel(record, nameField, emailField),
      };
    });
    return {
      organizationId,
      objectName,
      records: records.slice(0, 25),
      nextAfter: records.length > 25 ? records[24].id : null,
    };
  });
}
export async function readSalesforceRecordFields(
  input: SalesforceRecordSelection,
) {
  if (!sfId.test(input.recordId) || !input.fieldNames.length)
    throw new SalesforceError('invalid_record_selection');
  return withSalesforceRead(async (organizationId) => {
    const object = await describedSalesforceObject(input.objectName);
    const names = selectSalesforceFields(object.fields, input.fieldNames);
    const query = `SELECT ${[...new Set(['Id', ...names])].join(',')} FROM ${input.objectName} WHERE Id = '${input.recordId}' LIMIT 1`;
    const result = await salesforceRequest(
      `/services/data/v66.0/query?q=${encodeURIComponent(query)}`,
    );
    if (
      result.done !== true ||
      result.records?.length !== 1 ||
      result.records[0].Id !== input.recordId
    )
      throw new SalesforceError('record_not_readable');
    const record = result.records[0];
    return {
      organizationId,
      objectName: input.objectName,
      recordId: input.recordId,
      values: names.map((name) => {
        if (!Object.hasOwn(record, name))
          throw new SalesforceError('field_not_readable');
        return { name, value: formatSalesforceValue(record[name]) };
      }),
    };
  }, input.organizationId);
}
