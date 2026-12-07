import { json, defaultProvider } from './service-harness.mjs';

export const browserReportId = '00O000000000001AAA';
export const browserOrg = '00D000000000001AAA';
const leadId = '00Q000000000001AAA';
export function reportBrowserProvider(state) {
  return (connector, path, options) => {
    if (connector !== 'salesforce') {
      return readOnlyMailProvider(connector, path, options);
    }
    if (options.method !== 'GET')
      throw new Error('Browser fixture forbids Salesforce writes');
    if (path === '/services/oauth2/userinfo')
      return json({
        organization_id: browserOrg,
        user_id: '005000000000001AAA',
      });
    if (path.includes('/analytics/reports/'))
      return json(reportResult(state.stale));
    if (path.endsWith('/describe'))
      return json({
        name: 'Lead',
        label: 'Lead',
        queryable: true,
        fields: [
          'Id',
          'FirstName',
          'LastName',
          'Email',
          'Company',
          'IsConverted',
          'HasOptedOutOfEmail',
        ].map((name) => ({ name, label: name, type: 'string' })),
      });
    const soql = new URL(path, 'https://fixture.invalid').searchParams.get('q');
    if (soql?.includes(' FROM Report '))
      return json({
        done: true,
        records: [
          {
            Id: browserReportId,
            Name: 'Browser prospects',
            FolderName: 'Sales',
          },
        ],
      });
    if (soql?.includes(' FROM Lead '))
      return json({
        done: true,
        records: [
          {
            Id: leadId,
            FirstName: 'Ada',
            LastName: 'Browser',
            Email: 'browser-lead@example.invalid',
            Company: 'Browser fixture',
            IsConverted: false,
            HasOptedOutOfEmail: false,
          },
        ].concat(
          soql.includes('00Q000000000002AAA')
            ? [
                {
                  Id: '00Q000000000002AAA',
                  FirstName: 'Other',
                  LastName: 'Browser',
                  Email: 'browser-other@example.invalid',
                  Company: 'Browser fixture',
                  IsConverted: false,
                  HasOptedOutOfEmail: false,
                },
              ]
            : [],
        ),
      });
    throw new Error('Unexpected browser Salesforce request');
  };
}

function readOnlyMailProvider(connector, path, options) {
  if (options?.method && options.method !== 'GET')
    throw new Error('Browser fixture forbids external writes');
  return defaultProvider(connector, path, options);
}

function reportResult(stale) {
  return {
    allData: true,
    hasDetailRows: true,
    reportMetadata: {
      id: browserReportId,
      name: 'Browser prospects',
      reportFormat: 'TABULAR',
      detailColumns: ['LEAD_ID'],
    },
    reportExtendedMetadata: {
      detailColumnInfo: { LEAD_ID: { entityColumnName: 'Lead.Id' } },
    },
    factMap: {
      'T!T': {
        rows: (stale ? [leadId, '00Q000000000002AAA'] : [leadId]).map(
          (value) => ({ dataCells: [{ value }] }),
        ),
      },
    },
  };
}
