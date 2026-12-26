import { eqImpulse } from './impulse.js';
import { normalizeSettings } from './settings.js';

let session = null;

function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

async function release(audio) {
  if (!audio) return;
  clearTimeout(audio.transition);
  stopTracks(audio.stream);
  await audio.context.close().catch(() => {});
}

async function withTimeout(promise, reason) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(reason)), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function setParameter(parameter, value, time, immediate) {
  parameter.cancelScheduledValues(time);
  if (immediate) parameter.setValueAtTime(value, time);
  else parameter.setTargetAtTime(value, time, 0.02);
}

function attachCurve(audio, bands, level) {
  const { context, source, output } = audio;
  const levelNode = context.createGain();
  levelNode.gain.value = level;

  let filter;
  if (bands.every(band => band.gain === bands[0].gain)) {
    filter = context.createGain();
    filter.gain.value = 10 ** (bands[0].gain / 20);
  } else {
    filter = context.createConvolver();
    filter.normalize = false;
    const impulse = eqImpulse(bands, context.sampleRate);
    const buffer = context.createBuffer(1, impulse.length, context.sampleRate);
    buffer.copyToChannel(impulse, 0);
    filter.buffer = buffer;
  }

  source.connect(filter).connect(levelNode).connect(output);
  return { filter, levelNode, bands };
}

function updateCurve(audio) {
  const bands = audio.settings.bands;
  const old = audio.curve;
  if (!old) {
    audio.curve = attachCurve(audio, bands, 1);
    return;
  }
  if (audio.transition || bands.every((band, index) =>
    band.frequency === old.bands[index].frequency && band.gain === old.bands[index].gain)) return;

  const next = attachCurve(audio, bands, 0);
  const fadeStart = audio.context.currentTime + 0.015;
  const fadeEnd = fadeStart + 0.035;
  next.levelNode.gain.setValueAtTime(0, fadeStart);
  old.levelNode.gain.setValueAtTime(1, fadeStart);
  next.levelNode.gain.linearRampToValueAtTime(1, fadeEnd);
  old.levelNode.gain.linearRampToValueAtTime(0, fadeEnd);
  audio.curve = next;

  audio.transition = setTimeout(() => {
    audio.source.disconnect(old.filter);
    old.filter.disconnect();
    old.levelNode.disconnect();
    audio.transition = null;
    updateCurve(audio);
  }, 65);
}

function applySettings(audio, settings, immediate = false) {
  const configuration = normalizeSettings(settings);
  const time = audio.context.currentTime;
  const previous = audio.settings;

  if (configuration.volume !== previous?.volume) {
    setParameter(audio.output.gain, configuration.volume / 100, time, immediate);
  }
  audio.settings = configuration;
  updateCurve(audio);
}

async function stop(tabId) {
  if (!session || session.tabId !== tabId) return;
  const old = session;
  session = null;
  await release(old);
}

async function start({ tabId, streamId, settings }) {
  const context = new AudioContext();
  let stream;
  let timedOut = false;

  try {
    await withTimeout(context.resume(), 'Не удалось запустить вывод звука.');
    const capture = navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
        },
      },
      video: false,
    }).then(result => {
      if (timedOut) stopTracks(result);
      return result;
    });

    stream = await withTimeout(capture, 'Вкладка не предоставила звук вовремя.');

    const [track] = stream.getAudioTracks();
    if (!track || track.readyState !== 'live') throw new Error('Вкладка не предоставила аудиодорожку.');

    const source = context.createMediaStreamSource(stream);
    const output = context.createGain();
    output.connect(context.destination);
    const next = { tabId, context, stream, source, output, curve: null, transition: null };
    applySettings(next, settings, true);

    const previous = session;
    session = next;
    track.addEventListener('ended', () => {
      if (session !== next) return;
      void stop(tabId).then(() => chrome.runtime.sendMessage({
        target: 'worker',
        type: 'capture-ended',
      })).catch(() => {});
    }, { once: true });
    await release(previous);
  } catch (error) {
    timedOut = true;
    if (session?.context === context) session = null;
    await release({ context, stream });
    throw error;
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.target !== 'audio' || sender.id !== chrome.runtime.id) return;
  if (message.type === 'status') {
    reply({ tabId: session?.tabId ?? null });
    return;
  }
  if (message.type === 'preview') {
    if (session && session.tabId === message.tabId) applySettings(session, message.settings);
    reply({ ok: true });
    return;
  }

  let pending;
  if (message.type === 'start') pending = start(message);
  if (message.type === 'stop') pending = stop(message.tabId);
  if (!pending) return;

  pending.then(
    () => reply({ tabId: session?.tabId ?? null }),
    error => reply({ error: error.message }),
  );
  return true;
});
