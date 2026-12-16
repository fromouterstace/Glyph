// This is an expected organization, not a credential or proof of access.
export const SEQUENCE_SALESFORCE_ORGANIZATION_ID = '00Diw000005QdyvEAC';

export function isSequenceSalesforceOrganization(id: string) {
  return (
    /^00D[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id) &&
    id.slice(0, 15) === SEQUENCE_SALESFORCE_ORGANIZATION_ID.slice(0, 15)
  );
}

export function verifiedSequenceSalesforceOrganization(id: string) {
  return isSequenceSalesforceOrganization(id) ? id : '';
}
