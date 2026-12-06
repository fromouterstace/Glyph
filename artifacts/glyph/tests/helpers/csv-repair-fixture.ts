export const repairOrg = '00Diw000004VvfeAAA';
export const repairLead = '00Q000000000001AAA';
export const originalBody = 'Hello,\nYour "launch" caught my attention.';
const canonical = [
  'SalesforceLeadId',
  'Email1_Subject',
  'Email1_Body',
  'Email2_Subject',
  'Email2_Body',
  'Email3_Breakup_Subject',
  'Email3_Breakup_Body',
  'POC email',
];
const legacy = [
  'Lead ID',
  'Email 1 (day 1) subject',
  'Email 1 body',
  'Email 2 (day 4) subject',
  'Email 2 body',
  'Email 3 (day 9) subject',
  'Email 3 body',
  'POC email',
];
export function repairCsv(id = '', oldHeaders = false) {
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return [
    (oldHeaders ? legacy : canonical).join(','),
    [
      id,
      'Subject 1',
      originalBody,
      'Subject 2',
      originalBody,
      'Subject 3',
      originalBody,
      'person@example.invalid',
    ]
      .map(quote)
      .join(','),
  ].join('\r\n');
}
export const repairResponse = () => ({
  organizationId: repairOrg,
  findings: [
    {
      row: 2,
      status: 'proposed' as const,
      proposedLeadId: repairLead,
      message: 'One exact eligible email match.',
    },
  ],
  explanation: 'Review the exact match before applying it.',
  explanationStatus: 'completed' as const,
});
export const repairFile = (value: string) =>
  ({
    name: 'outreach.csv',
    size: value.length,
    text: async () => value,
  }) as File;
