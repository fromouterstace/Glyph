const calendarTaskField = 'Calendar_to_LinkedIn_Task__c';

export function normalizeCalendarClickUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname === '/'
    )
      return null;
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

export function isCalendarClickUrl(
  clickedUrl: string | null | undefined,
  configuredUrl: string | null | undefined,
) {
  if (!clickedUrl || !configuredUrl) return false;
  const clicked = normalizeCalendarClickUrl(clickedUrl);
  const configured = normalizeCalendarClickUrl(configuredUrl);
  return !!clicked && clicked === configured;
}

export function singleRecipientEmail(message: {
  recipientEmail: string;
  toEmails: string[];
  ccEmails: string[];
  bccEmails: string[];
}) {
  const recipients = [
    ...message.toEmails,
    ...message.ccEmails,
    ...message.bccEmails,
  ]
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const unique = [...new Set(recipients)];
  const address = message.recipientEmail.trim().toLowerCase();
  return unique.length === 1 &&
    unique[0] === address &&
    /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(address) &&
    address.length <= 254
    ? address
    : null;
}

export const salesforceCalendarClickField = calendarTaskField;
