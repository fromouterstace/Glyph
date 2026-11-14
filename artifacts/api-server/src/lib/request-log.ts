export function serializeRequestLog(req: {
  id?: string | number;
  method: string;
  url?: string;
}) {
  return {
    id: req.id,
    method: req.method,
    url: req.url
      ?.split('?')[0]
      .replace(/(\/__clerk\/v1\/client\/sessions\/)[^/]+/g, '$1[redacted]')
      .replace(/(\/glyph\/[tl]\/)[^/]+/g, '$1[redacted]')
      .replace(/(\/glyph\/public\/calendar\/bookings\/)[^/]+/g, '$1[redacted]'),
  };
}

export function serializeResponseLog(res: { statusCode: number }) {
  return { statusCode: res.statusCode };
}
