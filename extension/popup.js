const BACKEND_URL = 'http://localhost:8000';

document.addEventListener('DOMContentLoaded', async () => {
  const { sessionActive, monitors = [], selectedSelector } = await chrome.storage.local.get(['sessionActive', 'monitors', 'selectedSelector']);
  
  updateUI(sessionActive);
  renderMonitors(monitors);
  if (selectedSelector) {
    document.getElementById('selectedPath').textContent = `Selected: ${selectedSelector.substring(0, 50)}...`;
  }
});

function updateUI(active) {
  document.getElementById('startBtn').style.display = active ? 'none' : 'block';
  document.getElementById('endBtn').style.display = active ? 'block' : 'none';
  document.getElementById('sessionStatus').className = active ? 'status active' : 'status';
}

function renderMonitors(monitors) {
  const list = document.getElementById('monitorList');
  list.innerHTML = monitors.map((m, i) => `
    <div class="monitor-item">
      <span class="remove" data-index="${i}">✕</span>
      <strong>${m.featureName}</strong><br>
      <span class="url">${m.url}</span>
    </div>
  `).join('') || '<div style="color:#999">No items monitored</div>';
  
  list.querySelectorAll('.remove').forEach(el => {
    el.onclick = async () => {
      const { monitors = [] } = await chrome.storage.local.get('monitors');
      monitors.splice(parseInt(el.dataset.index), 1);
      await chrome.storage.local.set({ monitors });
      renderMonitors(monitors);
    };
  });
}

document.getElementById('startBtn').onclick = async () => {
  await chrome.storage.local.set({ sessionActive: true, monitors: [] });
  updateUI(true);
  renderMonitors([]);
};

document.getElementById('endBtn').onclick = async () => {
  await chrome.storage.local.set({ sessionActive: false, selectedSelector: null });
  updateUI(false);
};

document.getElementById('selectBtn').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await chrome.tabs.sendMessage(tab.id, { action: 'startSelection' });
  window.close();
};

document.getElementById('addBtn').onclick = async () => {
  const featureName = document.getElementById('featureName').value.trim();
  const email = document.getElementById('email').value.trim();
  const { selectedSelector } = await chrome.storage.local.get('selectedSelector');
  
  if (!featureName || !email || !selectedSelector) {
    alert('Please fill all fields and select an element');
    return;
  }
  
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { monitors = [] } = await chrome.storage.local.get('monitors');
  
  monitors.push({
    url: tab.url,
    featureName,
    email,
    selector: selectedSelector,
    currentValue: null,
    previousValue: null
  });
  
  await chrome.storage.local.set({ monitors, selectedSelector: null });
  document.getElementById('featureName').value = '';
  document.getElementById('selectedPath').textContent = '';
  renderMonitors(monitors);
};

document.getElementById('syncBtn').onclick = async () => {
  const { monitors = [] } = await chrome.storage.local.get('monitors');
  if (!monitors.length) {
    alert('No items to sync');
    return;
  }
  
  try {
    const res = await fetch(`${BACKEND_URL}/monitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ monitors })
    });
    if (res.ok) alert('Synced successfully!');
    else alert('Sync failed');
  } catch (e) {
    alert('Backend not reachable');
  }
};
