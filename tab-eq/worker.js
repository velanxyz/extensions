const audioPage = 'audio.html';
let queue = Promise.resolve();

async function audioMessage(message) {
  const result = await chrome.runtime.sendMessage({ ...message, target: 'audio' });
  if (result?.error) throw new Error(result.error);
  return result;
}

async function handle({ type, tabId, settings }) {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  const open = contexts.length > 0;

  if (type === 'start') {
    if (open && (await audioMessage({ type: 'status' })).tabId === tabId) return { tabId };
    if (!open) {
      await chrome.offscreen.createDocument({
        url: audioPage,
        reasons: ['USER_MEDIA'],
        justification: 'Process the selected tab’s audio after the popup closes.',
      });
    }
    try {
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
      return await audioMessage({ type, tabId, streamId, settings });
    } catch (error) {
      if (!open) await chrome.offscreen.closeDocument().catch(() => {});
      throw error;
    }
  }

  if (!open) return { tabId: null };
  const state = await audioMessage(type === 'stop' ? { type, tabId } : { type: 'status' });
  if (state.tabId === null && (type === 'stop' || type === 'capture-ended')) {
    await chrome.offscreen.closeDocument();
  }
  return state;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.target !== 'worker' || sender.id !== chrome.runtime.id) return;
  queue = queue.then(() => handle(message)).catch(error => ({ error: error.message }));
  queue.then(reply);
  return true;
});
