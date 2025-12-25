let selectionMode = false;
let overlay = null;
let currentHighlight = null;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'startSelection') {
    startSelectionMode();
  }
});

function startSelectionMode() {
  selectionMode = true;
  document.body.style.cursor = 'crosshair';
  
  overlay = document.createElement('div');
  overlay.id = 'wpm-overlay';
  overlay.innerHTML = '<div id="wpm-tooltip">Click to select element (ESC to cancel)</div>';
  document.body.appendChild(overlay);
  
  document.addEventListener('mouseover', handleMouseOver, true);
  document.addEventListener('click', handleClick, true);
  document.addEventListener('keydown', handleKeyDown, true);
}

function stopSelectionMode() {
  selectionMode = false;
  document.body.style.cursor = '';
  if (overlay) overlay.remove();
  if (currentHighlight) currentHighlight.style.outline = '';
  document.removeEventListener('mouseover', handleMouseOver, true);
  document.removeEventListener('click', handleClick, true);
  document.removeEventListener('keydown', handleKeyDown, true);
}

function handleMouseOver(e) {
  if (!selectionMode || e.target.id?.startsWith('wpm-')) return;
  e.stopPropagation();
  
  if (currentHighlight) currentHighlight.style.outline = '';
  currentHighlight = e.target;
  currentHighlight.style.outline = '2px solid #4CAF50';
}

function handleClick(e) {
  if (!selectionMode || e.target.id?.startsWith('wpm-')) return;
  e.preventDefault();
  e.stopPropagation();
  
  const selector = generateSelector(e.target);
  chrome.storage.local.set({ selectedSelector: selector });
  stopSelectionMode();
}

function handleKeyDown(e) {
  if (e.key === 'Escape') stopSelectionMode();
}

function generateSelector(el) {
  // Try ID first
  if (el.id) return `#${el.id}`;
  
  // Try unique class combination
  if (el.className && typeof el.className === 'string') {
    const classes = el.className.trim().split(/\s+/).filter(c => c);
    if (classes.length) {
      const selector = '.' + classes.join('.');
      if (document.querySelectorAll(selector).length === 1) return selector;
    }
  }
  
  // Generate CSS path
  const path = [];
  while (el && el.nodeType === Node.ELEMENT_NODE) {
    let selector = el.tagName.toLowerCase();
    if (el.id) {
      path.unshift(`#${el.id}`);
      break;
    }
    const siblings = el.parentNode ? Array.from(el.parentNode.children).filter(c => c.tagName === el.tagName) : [];
    if (siblings.length > 1) {
      selector += `:nth-of-type(${siblings.indexOf(el) + 1})`;
    }
    path.unshift(selector);
    el = el.parentNode;
  }
  return path.join(' > ');
}
