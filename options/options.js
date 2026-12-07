import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/core.js';

const form = document.querySelector('#settingsForm');
const settingsFields = document.querySelector('#settingsFields');
const enabled = document.querySelector('#enabled');
const inactivityMinutes = document.querySelector('#inactivityMinutes');
const protectPinned = document.querySelector('#protectPinned');
const protectAudible = document.querySelector('#protectAudible');
const excludedDomains = document.querySelector('#excludedDomains');
const resetButton = document.querySelector('#resetButton');
const saveStatus = document.querySelector('#saveStatus');
const retryButton = document.querySelector('#retryButton');

let settingsLoaded = false;
let busy = false;

function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response || {});
    });
  });
}

function populate(settingsInput) {
  const settings = normalizeSettings(settingsInput);
  enabled.checked = settings.enabled;
  inactivityMinutes.value = settings.inactivityMinutes;
  protectPinned.checked = settings.protectPinned;
  protectAudible.checked = settings.protectAudible;
  excludedDomains.value = settings.excludedDomains.join('\n');
}

function readForm() {
  return normalizeSettings({
    enabled: enabled.checked,
    inactivityMinutes: inactivityMinutes.value,
    protectPinned: protectPinned.checked,
    protectAudible: protectAudible.checked,
    excludedDomains: excludedDomains.value,
  });
}

function setBusy(value) {
  busy = value;
  settingsFields.disabled = busy || !settingsLoaded;
  retryButton.disabled = busy;
}

function restoreFocus(previous, target = previous) {
  if (previous && (document.activeElement === previous || document.activeElement === document.body)) {
    target.focus();
  }
}

async function requestSettings(message) {
  const response = await sendMessage(message);
  if (response.error) throw new Error(response.error);
  const settings = response.settings;
  if (!settings || !Object.keys(DEFAULT_SETTINGS).every(key => Object.hasOwn(settings, key))) {
    throw new Error('The extension did not return complete settings.');
  }
  return settings;
}

async function loadSettings() {
  if (busy || settingsLoaded) return;
  const focusedRetry = document.activeElement === retryButton ? retryButton : null;
  setBusy(true);
  saveStatus.textContent = 'Loading settings…';
  try {
    populate(await requestSettings({ action: 'GET_SETTINGS' }));
    settingsLoaded = true;
    retryButton.hidden = true;
    saveStatus.textContent = '';
  } catch (error) {
    saveStatus.textContent = `Could not load settings: ${error.message}`;
    retryButton.hidden = false;
  } finally {
    setBusy(false);
    restoreFocus(focusedRetry, settingsLoaded ? enabled : retryButton);
  }
}

async function writeSettings(action, progress, success, errorVerb) {
  if (!settingsLoaded || busy) return;
  const active = document.activeElement;
  const focused = active !== document.body && settingsFields.contains(active) ? active : null;
  const message = action === 'SAVE_SETTINGS' ? { action, settings: readForm() } : { action };
  setBusy(true);
  saveStatus.textContent = progress;
  try {
    populate(await requestSettings(message));
    saveStatus.textContent = success;
  } catch (error) {
    saveStatus.textContent = `Could not ${errorVerb}: ${error.message}`;
  } finally {
    setBusy(false);
    restoreFocus(focused);
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  return writeSettings('SAVE_SETTINGS', 'Saving…', 'Saved', 'save');
});
resetButton.addEventListener('click',
  () => writeSettings('RESET_SETTINGS', 'Resetting…', 'Defaults restored', 'reset'));
retryButton.addEventListener('click', loadSettings);
loadSettings();
