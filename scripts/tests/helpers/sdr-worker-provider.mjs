import { edge, json, mailbox, defaultProvider } from './service-harness.mjs';

export function installSdrSendProvider() {
  const sent = [],
    metadata = new Map();
  edge.proxy.mockImplementation((connection, path, options) => {
    if (path.endsWith('/messages/send')) {
      const payload = JSON.parse(options.body);
      const mime = Buffer.from(payload.raw, 'base64url').toString();
      const id = `sequence-sent-${sent.length + 1}`;
      const threadId = payload.threadId ?? `thread-${id}`;
      const bodies = [
        ...mime.matchAll(
          /Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g,
        ),
      ]
        .map((match) =>
          Buffer.from(match[1].replace(/\r\n/g, ''), 'base64').toString(),
        )
        .join('\n');
      sent.push({ payload, mime, bodies });
      metadata.set(id, {
        id,
        threadId,
        payload: {
          headers: [
            {
              name: 'Message-ID',
              value: mime.match(/Message-ID: ([^\r\n]+)/)[1],
            },
            { name: 'From', value: mailbox },
            { name: 'To', value: mime.match(/To: ([^\r\n]+)/)[1] },
          ],
        },
      });
      return json({ id, threadId });
    }
    const match = path.match(/\/messages\/(sequence-sent-\d+)\?/);
    if (match) return json(metadata.get(match[1]));
    return defaultProvider(connection, path, options);
  });
  return sent;
}
