export function modelText(value) {
  return {
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: JSON.stringify(value) }],
  };
}
export function nativePages(pages) {
  return {
    stop_reason: 'end_turn',
    content: pages.map(([url, text, title = 'Public company page']) => ({
      type: 'web_fetch_tool_result',
      tool_use_id: 'srvtoolu_fixture',
      content: {
        type: 'web_fetch_result',
        url,
        retrieved_at: '2026-11-29T00:00:00Z',
        content: {
          type: 'document',
          title,
          source: { type: 'text', data: text },
        },
      },
    })),
  };
}
