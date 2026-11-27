import { z } from 'zod';
import {
  readSalesforceResource,
  salesforceIdentity,
  SalesforceError,
} from './salesforce-provider';

export const sfName = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
export const sfId = /^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/;
const fieldSchema = z.object({
  name: z.string().regex(sfName),
  label: z.string(),
  type: z.string(),
  custom: z.boolean().optional(),
  deprecatedAndHidden: z.boolean().optional(),
  accessible: z.boolean().optional(),
  filterable: z.boolean().optional(),
  nameField: z.boolean().optional(),
});
const descriptionSchema = z.object({
  name: z.string().regex(sfName),
  label: z.string(),
  queryable: z.boolean(),
  fields: z.array(fieldSchema).max(10000),
});
export async function describedSalesforceObject(objectName: string) {
  if (!sfName.test(objectName))
    throw new SalesforceError('invalid_object_name');
  const result = descriptionSchema.parse(
    await readSalesforceResource(
      `/services/data/v66.0/sobjects/${objectName}/describe`,
    ),
  );
  if (result.name !== objectName || !result.queryable)
    throw new SalesforceError('object_not_readable');
  return {
    ...result,
    fields: result.fields.filter(
      (field) => !field.deprecatedAndHidden && field.accessible !== false,
    ),
  };
}
export async function withSalesforceRead<T>(
  read: (organizationId: string) => Promise<T>,
  expectedOrganization?: string,
) {
  const before = await salesforceIdentity();
  if (expectedOrganization && before.organizationId !== expectedOrganization)
    throw new SalesforceError('organization_changed');
  const result = await read(before.organizationId);
  const after = await salesforceIdentity();
  if (
    before.organizationId !== after.organizationId ||
    before.userId !== after.userId
  )
    throw new SalesforceError('connection_changed');
  return result;
}
export function selectSalesforceFields(
  fields: z.infer<typeof fieldSchema>[],
  names: string[],
) {
  if (names.length > 200) throw new SalesforceError('too_many_fields');
  const unique = [...new Set(names.map((name) => name.toLowerCase()))];
  return unique.map((name) => {
    if (!sfName.test(name)) throw new SalesforceError('invalid_field_name');
    const field = fields.find((field) => field.name.toLowerCase() === name);
    if (!field) throw new SalesforceError('field_not_readable');
    return field.name;
  });
}
export function formatSalesforceValue(value: unknown): string | null {
  if (value == null) return null;
  const result = (
    typeof value === 'object' ? JSON.stringify(value) : String(value)
  )
    .replace(/\r\n?/g, '\n')
    .trim();
  if (
    result.length > 50000 ||
    /\p{Cc}/u.test(result.replaceAll('\n', '').replaceAll('\t', ''))
  )
    throw new SalesforceError('field_value_not_email_safe');
  return result || null;
}
