const $ = (id) => document.getElementById(id);
const originPolicy = globalThis.GlyphOriginPolicy;
$('origin').value = originPolicy.publishedOrigin;
let refreshRevision = 0;
let connecting = false;
const send = async (action, extra = {}) => {
  const response = await globalThis.glyphMessaging.send({
    channel: 'glyph:background',
    action,
    ...extra,
  });
  if (!response?.ok) throw new Error(response?.error || 'Connection failed.');
  return response.data;
};
async function refresh() {
  if (connecting) return;
  const revision = ++refreshRevision;
  $('error').textContent = '';
  try {
    const status = await send('status');
    if (revision !== refreshRevision) return;
    if (status.origin)
      $('origin').value = originPolicy.appOrigin(status.origin);
    $('state').textContent = status.connected
      ? 'Connected to Gmail'
      : status.origin
        ? 'Connection needs attention'
        : 'Not connected yet';
    $('account').textContent = status.connected
      ? status.email
      : status.error ||
        (status.origin
          ? 'Sign in on the Glyph tab, connect Gmail there, then check again.'
          : 'Click Connect Glyph to open the published app and sign in.');
  } catch (e) {
    if (revision === refreshRevision) $('error').textContent = e.message;
  }
}
$('connect').addEventListener('click', async () => {
  if (connecting) return;
  connecting = true;
  const revision = ++refreshRevision;
  $('connect').disabled = true;
  $('refresh').disabled = true;
  $('disconnect').disabled = true;
  $('connect').textContent = 'Opening Glyph…';
  $('error').textContent = '';
  try {
    const origin = originPolicy.appOrigin($('origin').value.trim());
    // Permission request stays inside this explicit user gesture.
    const granted = await chrome.permissions.request({
      origins: [`${origin}/*`],
    });
    if (!granted) throw new Error('Access to the Glyph app was not approved.');
    await send('connect', { origin });
    if (revision !== refreshRevision) return;
    $('state').textContent = 'Finish connecting on the Glyph tab';
    $('account').textContent =
      'Sign in with the verified email that owns your Gmail. Then choose Connect Gmail and approve access.';
  } catch (e) {
    if (revision === refreshRevision) $('error').textContent = e.message;
  } finally {
    connecting = false;
    $('connect').disabled = false;
    $('refresh').disabled = false;
    $('disconnect').disabled = false;
    $('connect').textContent = 'Connect Glyph';
  }
});
$('refresh').addEventListener('click', refresh);
$('disconnect').addEventListener('click', async () => {
  if (connecting) return;
  ++refreshRevision;
  try {
    await send('disconnect');
    $('state').textContent = 'Disconnected';
    $('account').textContent = '';
  } catch (e) {
    $('error').textContent = e.message;
  }
});
void refresh();
