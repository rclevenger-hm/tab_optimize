import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/core.js';

let instance = 0;
const saved = {
  ...DEFAULT_SETTINGS, enabled: false, inactivityMinutes: 45, excludedDomains: ['example.test'],
};
const settle = () => new Promise(resolve => setImmediate(resolve));

async function openOptions() {
  const elements = new Map();
  const queue = [];
  const body = {};
  globalThis.document = {
    body, activeElement: body,
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, {
        value: '', checked: false, disabled: false, hidden: true, textContent: '', listeners: {},
        addEventListener(name, handler) { this.listeners[name] = handler; },
      });
      return elements.get(selector);
    },
  };
  globalThis.chrome = { runtime: {
    sendMessage(message, respond) { queue.push({ message, respond }); },
  } };
  await import(`../options/options.js?instance=${++instance}`);
  const get = id => document.querySelector(`#${id}`);
  return {
    get, queue,
    save: () => get('settingsForm').listeners.submit({ preventDefault() {} }),
    reset: () => get('resetButton').listeners.click(),
    retry: () => get('retryButton').listeners.click(),
    async respond(action, data) {
      const request = queue.shift();
      assert.equal(request?.message.action, action);
      request.respond(data);
      await settle();
      return request.message;
    },
  };
}

test('load and a pending save block writes and do not overwrite a newer edit', async () => {
  const app = await openOptions();
  assert.equal(app.get('settingsFields').disabled, true);
  await app.save();
  await app.reset();
  assert.equal(app.queue.length, 1);

  await app.respond('GET_SETTINGS', { settings: saved });
  assert.equal(app.get('settingsFields').disabled, false);
  assert.equal(app.get('inactivityMinutes').value, 45);

  app.get('inactivityMinutes').value = '75';
  const save = app.save();
  assert.equal(app.get('settingsFields').disabled, true);
  await app.reset();
  await app.save();
  assert.equal(app.queue.length, 1);
  const request = await app.respond('SAVE_SETTINGS', { settings: { ...saved, inactivityMinutes: 75 } });
  assert.deepEqual(request.settings, { ...saved, inactivityMinutes: 75 });
  await save;
  assert.equal(app.get('settingsFields').disabled, false);
  assert.equal(app.get('saveStatus').textContent, 'Saved');
});

test('failed and incomplete initial reads keep the form locked until a successful retry', async () => {
  const app = await openOptions();
  await app.respond('GET_SETTINGS', { error: 'Storage temporarily unavailable' });
  assert.equal(app.get('settingsFields').disabled, true);
  assert.equal(app.get('retryButton').hidden, false);
  assert.match(app.get('saveStatus').textContent, /Could not load settings/);
  await app.save();
  await app.reset();
  assert.equal(app.queue.length, 0);

  let retry = app.retry();
  assert.equal(app.get('retryButton').disabled, true);
  await app.retry();
  assert.equal(app.queue.length, 1);
  await app.respond('GET_SETTINGS', { settings: { enabled: false } });
  await retry;
  assert.equal(app.get('settingsFields').disabled, true);
  assert.equal(app.get('retryButton').hidden, false);

  retry = app.retry();
  await app.respond('GET_SETTINGS', { settings: saved });
  await retry;
  assert.equal(app.get('settingsFields').disabled, false);
  assert.equal(app.get('retryButton').hidden, true);
  assert.equal(app.get('excludedDomains').value, 'example.test');

  const reset = app.reset();
  assert.equal(app.get('settingsFields').disabled, true);
  await app.respond('RESET_SETTINGS', { settings: DEFAULT_SETTINGS });
  await reset;
  assert.equal(app.get('settingsFields').disabled, false);
  assert.equal(app.get('saveStatus').textContent, 'Defaults restored');
});

test('failed writes unlock the form without replacing the unsaved edit', async () => {
  const app = await openOptions();
  await app.respond('GET_SETTINGS', { settings: saved });
  app.get('excludedDomains').value = 'new.test';
  const save = app.save();
  await app.respond('SAVE_SETTINGS', { error: 'Could not write storage' });
  await save;
  assert.equal(app.get('settingsFields').disabled, false);
  assert.equal(app.get('excludedDomains').value, 'new.test');
  assert.match(app.get('saveStatus').textContent, /Could not save/);
  const retry = app.save();
  const request = await app.respond('SAVE_SETTINGS', { settings: { ...saved, excludedDomains: ['new.test'] } });
  await retry;
  assert.deepEqual(request.settings.excludedDomains, ['new.test']);
});
