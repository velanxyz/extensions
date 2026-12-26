import { limits, moveBand, normalizeSettings } from './settings.js';

const byId = id => document.getElementById(id);
const controls = byId('controls');
const toggle = byId('toggle');
const plot = byId('plot');
const curve = byId('curve');
const values = byId('values');
const frequency = byId('frequency');
const gain = byId('gain');
const volume = byId('volume');
const volumeValue = byId('volume-value');
const errorText = byId('error');
const [minGain, maxGain] = limits.gain;
const left = 21, right = plot.clientWidth - left;
const halfHeight = (plot.clientHeight - 21 - 33) / 2;
const zero = 21 + halfHeight;
const dbPerPixel = maxGain / halfHeight;
const signed = value => (value > 0 ? '+' : '') + value;

let tabId;
let settings;
let selected = -1;
let enabled = false;
let frame = null;
let drag = null;

function report(error) {
  errorText.textContent = error.message || 'Не удалось изменить состояние эквалайзера.';
}

function preview() {
  frame = null;
  if (!enabled) return;
  void chrome.runtime.sendMessage({ target: 'audio', type: 'preview', tabId, settings }).catch(report);
}

function change(final) {
  if (!final) {
    if (enabled && frame === null) frame = requestAnimationFrame(preview);
    return;
  }
  if (frame !== null) cancelAnimationFrame(frame);
  preview();
  void chrome.storage.local.set({ settings }).catch(report);
}

function draw() {
  let path = '';
  let previousX, previousY;
  settings.bands.forEach((band, i) => {
    const x = left + Math.log10(band.frequency / 20) / 3 * (right - left);
    const y = zero - band.gain / dbPerPixel;
    const point = points[i];
    point.style.left = x + 'px';
    point.style.top = y + 'px';
    point.classList.toggle('selected', selected === i);
    point.setAttribute('aria-label', band.frequency + ' Гц, ' + signed(band.gain) + ' дБ');
    if (!i) path = 'M ' + left + ' ' + y + ' H ' + x;
    else {
      const dx = (x - previousX) / 3;
      path += ' C ' + [previousX + dx, previousY, x - dx, y, x, y].join(' ');
    }
    previousX = x;
    previousY = y;
  });
  curve.setAttribute('d', path + ' H ' + right);
  values.hidden = selected < 0;
  if (selected >= 0) {
    frequency.value = settings.bands[selected].frequency;
    gain.value = signed(settings.bands[selected].gain);
  }
}

function adjust(hz, db, final = true) {
  if (hz !== null) selected = moveBand(settings.bands, selected, hz);
  if (db !== null) {
    settings.bands[selected].gain = Math.min(maxGain, Math.max(minGain, Math.round(db * 2) / 2));
  }
  draw();
  change(final);
}

const points = normalizeSettings().bands.map((_, index) => {
  const point = document.createElement('button');
  point.className = 'point';
  point.type = 'button';
  point.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    selected = index;
    draw();
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      ...settings.bands[index], moved: false,
    };
    point.setPointerCapture(event.pointerId);
  });
  point.addEventListener('click', event => {
    if (event.detail === 0) {
      selected = index;
      draw();
    }
  });
  point.addEventListener('dblclick', () => {
    selected = index;
    adjust(null, 0);
  });
  point.addEventListener('keydown', event => {
    if (drag || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    selected = index;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const step = event.key === 'ArrowRight' ? 1 : -1;
      selected = (index + step + points.length) % points.length;
      points[selected].focus();
      draw();
    } else {
      adjust(null, settings.bands[index].gain + (event.key === 'ArrowUp' ? 0.5 : -0.5));
    }
  });
  plot.append(point);
  return point;
});

plot.addEventListener('pointermove', event => {
  if (event.pointerId !== drag?.id) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 2) return;
  drag.moved = true;
  const hz = drag.frequency * 1000 ** ((Math.abs(dx) < 3 ? 0 : dx) / (right - left));
  const db = drag.gain - dy * dbPerPixel;
  adjust(hz, dy && Math.abs(db) < 1.5 ? 0 : db, false);
});

plot.addEventListener('lostpointercapture', event => {
  if (event.pointerId !== drag?.id) return;
  if (drag.moved) {
    if (document.activeElement !== points[selected]) points[selected].focus();
    change(true);
  }
  drag = null;
});

plot.addEventListener('click', event => {
  if (event.target !== plot) return;
  selected = -1;
  draw();
});

function renderVolume() {
  settings.volume = volume.valueAsNumber;
  volumeValue.value = volume.value + '%';
  volume.style.setProperty('--level', settings.volume / 2 + '%');
  volume.setAttribute('aria-valuetext', volumeValue.value);
}

function setVolume(value) {
  volume.value = value;
  renderVolume();
  change(true);
}

volume.addEventListener('input', () => {
  renderVolume();
  change(false);
});
volume.addEventListener('change', () => change(true));
volume.addEventListener('dblclick', () => setVolume(100));

for (const field of [frequency, gain, volumeValue]) {
  const current = () => field === volumeValue ? settings.volume
    : settings.bands[selected][field.id];
  field.addEventListener('focus', () => {
    field.value = current();
    field.select();
  });
  field.addEventListener('keydown', event => {
    if (event.key === 'Escape') field.value = current();
    if (event.key === 'Enter' || event.key === 'Escape') field.blur();
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const step = field === gain ? 0.5 : 1;
      field.value = Number(field.value.replace(',', '.')) + (event.key === 'ArrowUp' ? step : -step);
    }
  });
  field.addEventListener('blur', () => {
    const raw = field.value.replace(',', '.').replace(/%$/, '').trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value === current()) {
      if (field === volumeValue) renderVolume();
      else draw();
    } else if (field === volumeValue) setVolume(value);
    else if (field === frequency) adjust(value, null);
    else adjust(null, value);
  });
}

byId('reset').addEventListener('click', () => {
  settings = normalizeSettings({ volume: settings.volume });
  selected = -1;
  draw();
  change(true);
});

async function setEnabled(on) {
  controls.disabled = true;
  errorText.textContent = '';
  try {
    const result = await chrome.runtime.sendMessage({
      target: 'worker', type: on ? 'start' : 'stop', tabId, settings,
    });
    if (result?.error) throw new Error(result.error);
    enabled = result.tabId === tabId;
  } catch (error) {
    report(error);
  } finally {
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.title = enabled ? 'Выключить' : 'Включить';
    toggle.setAttribute('aria-label', toggle.title);
    controls.disabled = false;
    const blocked = !enabled && !!errorText.textContent;
    for (const input of controls.elements) {
      if (input !== toggle) input.disabled = blocked;
    }
  }
}

toggle.addEventListener('click', () => setEnabled(!enabled));

try {
  const [[tab], stored] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.local.get('settings'),
  ]);
  if (tab?.id == null) throw new Error('Вкладка недоступна.');
  tabId = tab.id;
  settings = normalizeSettings(stored.settings);
  draw();
  volume.value = settings.volume;
  renderVolume();
  await setEnabled(true);
} catch (error) {
  report(error);
}
