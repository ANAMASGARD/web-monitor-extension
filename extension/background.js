// Background service worker for handling alarms and notifications
const BACKEND_URL = 'http://localhost:8000';

// Listen for messages from popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'valueChanged') {
    handleValueChange(msg.monitor);
  }
  return true;
});

// Handle value change - notify user
async function handleValueChange(monitor) {
  // Show browser notification
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/icon48.png',
    title: `Change Detected: ${monitor.featureName}`,
    message: `Value changed from "${truncate(monitor.previousValue, 50)}" to "${truncate(monitor.currentValue, 50)}"`,
    priority: 2
  });

  // Send to backend for email notification
  try {
    await fetch(`${BACKEND_URL}/notify-change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: monitor.email,
        featureName: monitor.featureName,
        url: monitor.url,
        oldValue: monitor.previousValue,
        newValue: monitor.currentValue
      })
    });
  } catch (e) {
    console.error('Failed to notify backend:', e);
  }
}

function truncate(str, len) {
  if (!str) return '';
  return str.length > len ? str.substring(0, len) + '...' : str;
}

// Set up periodic check alarm
chrome.alarms.create('periodicCheck', { periodInMinutes: 60 });

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'periodicCheck') {
    // Trigger backend check
    try {
      await fetch(`${BACKEND_URL}/check-now`, { method: 'POST' });
    } catch (e) {
      console.error('Backend check failed:', e);
    }
  }
});
