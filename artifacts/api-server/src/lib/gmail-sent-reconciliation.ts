export async function findSentMessage(
  request: (ownerId: string, path: string) => Promise<Response>,
  ownerId: string,
  rfcMessageId: string,
): Promise<string | null> {
  const response = await request(
    ownerId,
    `/messages?q=${encodeURIComponent(`in:sent rfc822msgid:${rfcMessageId}`)}&maxResults=1`,
  );
  if (!response.ok)
    throw new Error(
      'Unable to reconcile Gmail send status. Do not retry automatically.',
    );
  const result = (await response.json()) as { messages?: { id: string }[] };
  return result.messages?.[0]?.id ?? null;
}
