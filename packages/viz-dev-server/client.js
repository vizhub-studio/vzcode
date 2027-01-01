// Trusted shell. Authored HTML only runs in the isolated child frame.
const frame = document.querySelector('iframe');
const message = document.querySelector('p');
let revision;
async function refresh() {
  try {
    const response = await fetch('status', { cache: 'no-store' });
    if (!response.ok) throw new Error('Preview server unavailable.');
    const state = await response.json();
    if (state.error) throw new Error(state.error);
    if (revision !== state.revision) {
      revision = state.revision;
      frame.src = 'preview';
    }
    frame.hidden = false;
    message.hidden = true;
  } catch (error) {
    frame.removeAttribute('src');
    frame.hidden = true;
    message.textContent = error.message;
    message.hidden = false;
    revision = undefined;
  } finally {
    if (document.body.hasAttribute('data-watch'))
      setTimeout(refresh, 500);
  }
}
if ('credentialless' in frame) {
  refresh();
} else {
  message.textContent = 'Preview requires a browser with credentialless iframe support (such as Chromium).';
}
