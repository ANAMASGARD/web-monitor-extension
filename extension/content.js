let selectionMode = false;
let overlay = null;
let currentHighlight = null;
let highlightBox = null;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'startSelection') {
    startSelectionMode();
    sendResponse({ status: 'started' });
  }
  if (msg.action === 'getValue') {
    const el = document.querySelector(msg.selector);
    sendResponse({ value: el ? el.textContent.trim() : null });
  }
  return true;
});

function startSelectionMode() {
  selectionMode = true;
  document.body.style.cursor = 'crosshair';

  // Create overlay
  overlay = document.createElement('div');
  overlay.id = 'wpm-overlay';
  overlay.innerHTML = `
    <div id="wpm-tooltip">
      <span>Click to select element</span>
      <small>Press ESC to cancel</small>
    </div>
  `;
  document.body.appendChild(overlay);

  // Create highlight box
  highlightBox = document.createElement('div');
  highlightBox.id = 'wpm-highlight-box';
  document.body.appendChild(highlightBox);

  document.addEventListener('mousemove', handleMouseMove, true);
  document.addEventListener('click', handleClick, true);
  document.addEventListener('keydown', handleKeyDown, true);
}

function stopSelectionMode() {
  selectionMode = false;
  document.body.style.cursor = '';
  if (overlay) overlay.remove();
  if (highlightBox) highlightBox.remove();
  if (currentHighlight) currentHighlight.classList.remove('wpm-selected');
  document.removeEventListener('mousemove', handleMouseMove, true);
  document.removeEventListener('click', handleClick, true);
  document.removeEventListener('keydown', handleKeyDown, true);
}

function handleMouseMove(e) {
  if (!selectionMode) return;

  const target = document.elementFromPoint(e.clientX, e.clientY);
  if (!target || target.id?.startsWith('wpm-')) return;

  if (currentHighlight !== target) {
    currentHighlight = target;
    updateHighlightBox(target);
  }
}

function updateHighlightBox(el) {
  const rect = el.getBoundingClientRect();
  highlightBox.style.top = `${rect.top + window.scrollY}px`;
  highlightBox.style.left = `${rect.left + window.scrollX}px`;
  highlightBox.style.width = `${rect.width}px`;
  highlightBox.style.height = `${rect.height}px`;
  highlightBox.style.display = 'block';

  // Show element info
  const tag = el.tagName.toLowerCase();
  const id = el.id ? `#${el.id}` : '';
  const cls = el.className && typeof el.className === 'string' 
    ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') 
    : '';
  highlightBox.setAttribute('data-info', `${tag}${id}${cls}`);
}

function handleClick(e) {
  if (!selectionMode) return;
  if (e.target.id?.startsWith('wpm-')) return;

  e.preventDefault();
  e.stopPropagation();

  const selector = generateSelector(e.target);
  const value = e.target.textContent?.trim();

  chrome.storage.local.set({ 
    selectedSelector: selector,
    selectedValue: value?.substring(0, 200)
  });

  // Show confirmation
  showConfirmation(e.target, selector);
  stopSelectionMode();
}

function handleKeyDown(e) {
  if (e.key === 'Escape') {
    stopSelectionMode();
  }
}

function generateSelector(el) {
  // Strategy 1: ID (most reliable)
  if (el.id && !el.id.match(/^\d/)) {
    return `#${CSS.escape(el.id)}`;
  }

  // Strategy 2: Unique data attributes
  for (const attr of el.attributes) {
    if (attr.name.startsWith('data-') && attr.value) {
      const selector = `[${attr.name}="${CSS.escape(attr.value)}"]`;
      if (document.querySelectorAll(selector).length === 1) {
        return selector;
      }
    }
  }

  // Strategy 3: Unique class combination
  if (el.className && typeof el.className === 'string') {
    const classes = el.className.trim().split(/\s+/).filter(c => c && !c.match(/^\d/));
    if (classes.length) {
      const selector = '.' + classes.map(c => CSS.escape(c)).join('.');
      if (document.querySelectorAll(selector).length === 1) {
        return selector;
      }
    }
  }

  // Strategy 4: Build path from nearest ID ancestor
  const path = [];
  let current = el;

  while (current && current !== document.body) {
    let segment = current.tagName.toLowerCase();

    if (current.id && !current.id.match(/^\d/)) {
      path.unshift(`#${CSS.escape(current.id)}`);
      break;
    }

    // Add nth-of-type for disambiguation
    const parent = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(c => c.tagName === current.tagName);
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        segment += `:nth-of-type(${index})`;
      }
    }

    path.unshift(segment);
    current = parent;
  }

  return path.join(' > ');
}

function showConfirmation(el, selector) {
  const rect = el.getBoundingClientRect();
  const confirm = document.createElement('div');
  confirm.id = 'wpm-confirm';
  confirm.innerHTML = `
    <div class="wpm-confirm-icon">✓</div>
    <div class="wpm-confirm-text">Element Selected!</div>
    <div class="wpm-confirm-selector">${selector.substring(0, 50)}${selector.length > 50 ? '...' : ''}</div>
  `;
  confirm.style.top = `${rect.top + window.scrollY - 80}px`;
  confirm.style.left = `${rect.left + window.scrollX + rect.width / 2}px`;
  document.body.appendChild(confirm);

  // Highlight selected element briefly
  el.classList.add('wpm-selected');

  setTimeout(() => {
    confirm.remove();
    el.classList.remove('wpm-selected');
  }, 2000);
}
