const BACKEND_URL = 'http://localhost:8000';

// State
let selectedInterval = 60;
let monitors = [];
let timers = {};

// DOM Elements
const elements = {
  sessionToggle: null,
  toggleLabel: null,
  configSection: null,
  customInterval: null,
  featureName: null,
  email: null,
  savedEmail: null,
  selectedInfo: null,
  monitorList: null,
  monitorCount: null,
  toast: null
};

document.addEventListener('DOMContentLoaded', init);

async function init() {
  // Cache DOM elements
  Object.keys(elements).forEach(key => {
    elements[key] = document.getElementById(key);
  });

  // Load saved state
  const data = await chrome.storage.local.get([
    'sessionActive', 'monitors', 'selectedSelector', 'savedEmail', 'selectedInterval'
  ]);

  monitors = data.monitors || [];
  selectedInterval = data.selectedInterval || 60;

  // Update UI
  elements.sessionToggle.checked = data.sessionActive || false;
  elements.toggleLabel.textContent = data.sessionActive ? 'ON' : 'OFF';
  elements.configSection.classList.toggle('disabled', !data.sessionActive);

  if (data.savedEmail) {
    elements.savedEmail.textContent = `Saved: ${data.savedEmail}`;
    elements.email.value = data.savedEmail;
  }

  if (data.selectedSelector) {
    elements.selectedInfo.textContent = `Selected: ${truncate(data.selectedSelector, 60)}`;
  }

  // Set active interval button
  document.querySelectorAll('.interval-btn').forEach(btn => {
    const val = btn.dataset.interval;
    btn.classList.toggle('active', 
      val === 'custom' ? ![60, 300].includes(selectedInterval) : parseInt(val) === selectedInterval
    );
  });

  if (![60, 300].includes(selectedInterval)) {
    elements.customInterval.style.display = 'flex';
    const h = Math.floor(selectedInterval / 3600);
    const m = Math.floor((selectedInterval % 3600) / 60);
    const s = selectedInterval % 60;
    document.getElementById('hours').value = h || '';
    document.getElementById('minutes').value = m || '';
    document.getElementById('seconds').value = s || '';
  }

  renderMonitors();
  setupEventListeners();
  startTimers();
}

function setupEventListeners() {
  // Session toggle
  elements.sessionToggle.addEventListener('change', async (e) => {
    const active = e.target.checked;
    elements.toggleLabel.textContent = active ? 'ON' : 'OFF';
    elements.configSection.classList.toggle('disabled', !active);

    if (active) {
      await chrome.storage.local.set({ sessionActive: true });
      showToast('Session started', 'success');
    } else {
      // End session - sync and clear
      if (monitors.length > 0) {
        await syncToBackend();
      }
      monitors = [];
      await chrome.storage.local.set({ 
        sessionActive: false, 
        monitors: [], 
        selectedSelector: null 
      });
      renderMonitors();
      showToast('Session ended', 'success');
    }
  });

  // Interval buttons
  document.querySelectorAll('.interval-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.interval-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      const val = btn.dataset.interval;
      if (val === 'custom') {
        elements.customInterval.style.display = 'flex';
      } else {
        elements.customInterval.style.display = 'none';
        selectedInterval = parseInt(val);
        chrome.storage.local.set({ selectedInterval });
      }
    });
  });

  // Custom interval inputs
  ['hours', 'minutes', 'seconds'].forEach(id => {
    document.getElementById(id).addEventListener('change', updateCustomInterval);
  });

  // Select element button
  document.getElementById('selectBtn').addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab.url.startsWith('chrome://')) {
      showToast('Cannot select on Chrome pages', 'error');
      return;
    }
    await chrome.tabs.sendMessage(tab.id, { action: 'startSelection' });
    window.close();
  });

  // Save email
  document.getElementById('saveEmailBtn').addEventListener('click', async () => {
    const email = elements.email.value.trim();
    if (!validateEmail(email)) {
      showToast('Invalid email address', 'error');
      return;
    }
    await chrome.storage.local.set({ savedEmail: email });
    elements.savedEmail.textContent = `Saved: ${email}`;
    showToast('Email saved', 'success');
  });

  // Add monitor
  document.getElementById('addBtn').addEventListener('click', addMonitor);

  // Sync button
  document.getElementById('syncBtn').addEventListener('click', syncToBackend);
}

function updateCustomInterval() {
  const h = parseInt(document.getElementById('hours').value) || 0;
  const m = parseInt(document.getElementById('minutes').value) || 0;
  const s = parseInt(document.getElementById('seconds').value) || 0;
  selectedInterval = h * 3600 + m * 60 + s;
  if (selectedInterval < 10) selectedInterval = 10; // Minimum 10 seconds
  chrome.storage.local.set({ selectedInterval });
}

async function addMonitor() {
  const featureName = elements.featureName.value.trim();
  const email = elements.email.value.trim();
  const { selectedSelector } = await chrome.storage.local.get('selectedSelector');

  // Validation
  if (!featureName) {
    showToast('Please enter a feature name', 'error');
    return;
  }
  if (!validateEmail(email)) {
    showToast('Please enter a valid email', 'error');
    return;
  }
  if (!selectedSelector) {
    showToast('Please select an element first', 'error');
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // Get current value from page
  let currentValue = null;
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (selector) => {
        const el = document.querySelector(selector);
        return el ? el.textContent.trim() : null;
      },
      args: [selectedSelector]
    });
    currentValue = result.result;
  } catch (e) {
    console.error('Failed to get value:', e);
  }

  const monitor = {
    id: Date.now().toString(),
    url: tab.url,
    featureName,
    email,
    selector: selectedSelector,
    interval: selectedInterval,
    currentValue,
    previousValue: null,
    status: currentValue ? 'active' : 'error',
    lastCheck: Date.now(),
    countdown: selectedInterval
  };

  monitors.push(monitor);
  await chrome.storage.local.set({ monitors, selectedSelector: null });

  // Clear form
  elements.featureName.value = '';
  elements.selectedInfo.textContent = '';

  renderMonitors();
  startTimerForMonitor(monitor);
  showToast('Monitor added', 'success');
}

function renderMonitors() {
  elements.monitorCount.textContent = monitors.length;

  if (monitors.length === 0) {
    elements.monitorList.innerHTML = '<div class="empty-state">No monitors yet. Add one above!</div>';
    return;
  }

  elements.monitorList.innerHTML = monitors.map(m => `
    <div class="monitor-card ${m.status}" data-id="${m.id}">
      <div class="card-header">
        <span class="card-name">${escapeHtml(m.featureName)}</span>
        <div class="card-actions">
          <button class="card-btn refresh" title="Refresh now">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M23 4v6h-6M1 20v-6h6"/>
              <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/>
            </svg>
          </button>
          <button class="card-btn delete" title="Remove">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
      </div>
      <div class="card-url">${escapeHtml(truncate(m.url, 50))}</div>
      <div class="card-value">
        <span>Current Value:</span><br>
        ${m.currentValue ? escapeHtml(truncate(m.currentValue, 100)) : '<em style="color:var(--text-muted)">Unable to fetch</em>'}
      </div>
      <div class="card-footer">
        <div class="card-timer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 6v6l4 2"/>
          </svg>
          <span class="countdown">${formatTime(m.countdown || m.interval)}</span>
        </div>
        <div class="card-status">
          <span class="status-dot ${m.status}"></span>
          <span>${m.status === 'active' ? 'Active' : m.status === 'error' ? 'Error' : 'Inactive'}</span>
        </div>
      </div>
    </div>
  `).join('');

  // Add event listeners
  elements.monitorList.querySelectorAll('.delete').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const card = e.target.closest('.monitor-card');
      const id = card.dataset.id;
      monitors = monitors.filter(m => m.id !== id);
      if (timers[id]) clearInterval(timers[id]);
      await chrome.storage.local.set({ monitors });
      renderMonitors();
      showToast('Monitor removed', 'success');
    });
  });

  elements.monitorList.querySelectorAll('.refresh').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const card = e.target.closest('.monitor-card');
      const id = card.dataset.id;
      await refreshMonitor(id);
    });
  });
}

function startTimers() {
  monitors.forEach(m => startTimerForMonitor(m));
}

function startTimerForMonitor(monitor) {
  if (timers[monitor.id]) clearInterval(timers[monitor.id]);

  timers[monitor.id] = setInterval(async () => {
    const m = monitors.find(x => x.id === monitor.id);
    if (!m) {
      clearInterval(timers[monitor.id]);
      return;
    }

    m.countdown = (m.countdown || m.interval) - 1;

    if (m.countdown <= 0) {
      m.countdown = m.interval;
      await refreshMonitor(m.id);
    }

    // Update countdown display
    const card = document.querySelector(`.monitor-card[data-id="${m.id}"]`);
    if (card) {
      card.querySelector('.countdown').textContent = formatTime(m.countdown);
    }

    await chrome.storage.local.set({ monitors });
  }, 1000);
}

async function refreshMonitor(id) {
  const m = monitors.find(x => x.id === id);
  if (!m) return;

  try {
    // Find tab with matching URL or create one
    const tabs = await chrome.tabs.query({});
    let tab = tabs.find(t => t.url === m.url);

    if (tab) {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: (selector) => {
          const el = document.querySelector(selector);
          return el ? el.textContent.trim() : null;
        },
        args: [m.selector]
      });

      if (result.result !== null) {
        m.previousValue = m.currentValue;
        m.currentValue = result.result;
        m.status = 'active';
        m.lastCheck = Date.now();

        if (m.previousValue && m.previousValue !== m.currentValue) {
          // Notify background script of change
          chrome.runtime.sendMessage({
            action: 'valueChanged',
            monitor: m
          });
        }
      } else {
        m.status = 'error';
      }
    } else {
      // Tab not open - mark as inactive
      m.status = 'inactive';
    }
  } catch (e) {
    console.error('Refresh error:', e);
    m.status = 'error';
  }

  await chrome.storage.local.set({ monitors });
  renderMonitors();
}

async function syncToBackend() {
  if (monitors.length === 0) {
    showToast('No monitors to sync', 'error');
    return;
  }

  try {
    const res = await fetch(`${BACKEND_URL}/monitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ monitors })
    });

    if (res.ok) {
      showToast('Synced to backend!', 'success');
    } else {
      showToast('Sync failed', 'error');
    }
  } catch (e) {
    showToast('Backend not reachable', 'error');
  }
}

// Utilities
function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function truncate(str, len) {
  return str.length > len ? str.substring(0, len) + '...' : str;
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function formatTime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function showToast(message, type = 'success') {
  elements.toast.textContent = message;
  elements.toast.className = `toast show ${type}`;
  setTimeout(() => {
    elements.toast.className = 'toast';
  }, 3000);
}
