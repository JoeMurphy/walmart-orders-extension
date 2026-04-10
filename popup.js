const statusEl = document.getElementById('status');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const reportBtn = document.getElementById('reportBtn');
const limitBtns = document.querySelectorAll('.order-limit .options button');
const consentModal = document.getElementById('consentModal');
const acceptBtn = document.getElementById('acceptBtn');
const declineBtn = document.getElementById('declineBtn');
const revokeLink = document.getElementById('revokeLink');
const deleteLink = document.getElementById('deleteLink');

const CONSENT_KEY = 'wmt_consent';
const CONSENT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

let selectedLimit = 50;
let pendingStart = false;

async function hasValidConsent() {
  const { [CONSENT_KEY]: c } = await chrome.storage.local.get(CONSENT_KEY);
  if (!c || !c.acceptedAt) return false;
  return Date.now() - c.acceptedAt < CONSENT_TTL_MS;
}

function showConsent() { consentModal.classList.add('show'); }
function hideConsent() { consentModal.classList.remove('show'); }

async function refreshReportBtn() {
  const { wmt_report_data } = await chrome.storage.local.get('wmt_report_data');
  reportBtn.style.display = wmt_report_data ? 'block' : 'none';
}

function setStatus(msg) {
  statusEl.textContent = msg;
}

// Order limit selection
limitBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    limitBtns.forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedLimit = parseInt(btn.dataset.limit);
  });
});

// Check if we're on the right page and if scraping is already running
async function checkState() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !tab.url.includes('walmart.com')) {
      setStatus('Navigate to walmart.com/orders first.');
      startBtn.disabled = true;
      stopBtn.style.display = 'none';
      return;
    }

    try {
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'get_status' });
      if (response && response.running) {
        setStatus(`Analyzing... ${response.progress || ''}`);
        startBtn.disabled = true;
        startBtn.textContent = 'Analyzing...';
        stopBtn.style.display = 'block';
        return;
      }
    } catch (e) {
      // Content script not loaded on this page — that's OK
    }

    // Not running — enable start if on orders page
    if (tab.url.includes('walmart.com/orders')) {
      startBtn.disabled = false;
      stopBtn.style.display = 'none';
    } else {
      setStatus('Navigate to walmart.com/orders first.');
      startBtn.disabled = true;
      stopBtn.style.display = 'none';
    }
  } catch (e) {
    setStatus('Navigate to walmart.com/orders first.');
    startBtn.disabled = true;
    stopBtn.style.display = 'none';
  }
}

async function actuallyStart() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;

    startBtn.disabled = true;
    startBtn.textContent = 'Analyzing...';
    stopBtn.style.display = 'block';
    setStatus('Starting analysis...');

    await chrome.tabs.sendMessage(tab.id, {
      type: 'start_scraping',
      maxOrders: selectedLimit,
    });
  } catch (e) {
    setStatus('Could not connect. Refresh the Walmart orders page and try again.');
    startBtn.disabled = false;
    startBtn.textContent = 'Analyze My Purchases';
    stopBtn.style.display = 'none';
  }
}

startBtn.addEventListener('click', async () => {
  if (await hasValidConsent()) {
    actuallyStart();
  } else {
    pendingStart = true;
    showConsent();
  }
});

acceptBtn.addEventListener('click', async () => {
  await chrome.storage.local.set({
    [CONSENT_KEY]: { acceptedAt: Date.now() },
  });
  hideConsent();
  if (pendingStart) {
    pendingStart = false;
    actuallyStart();
  }
});

declineBtn.addEventListener('click', () => {
  pendingStart = false;
  hideConsent();
  setStatus('Consent declined. No analysis was run.');
});

revokeLink.addEventListener('click', async () => {
  await chrome.storage.local.remove(CONSENT_KEY);
  setStatus('Consent revoked. You\'ll be asked again next time.');
});

deleteLink.addEventListener('click', async () => {
  if (!confirm('Delete all locally stored Walmart data? This cannot be undone.')) return;
  await chrome.storage.local.remove(['wmt_report_data', CONSENT_KEY]);
  setStatus('All local data deleted.');
  refreshReportBtn();
});

reportBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('report.html') });
});

stopBtn.addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;

    await chrome.tabs.sendMessage(tab.id, { type: 'stop_scraping' });
    setStatus('Stopped.');
    startBtn.disabled = false;
    startBtn.textContent = 'Analyze My Purchases';
    stopBtn.style.display = 'none';
  } catch (e) {
    setStatus('Stopped.');
    startBtn.disabled = false;
    startBtn.textContent = 'Analyze My Purchases';
    stopBtn.style.display = 'none';
  }
});

// Listen for status updates from content script
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'status') {
    setStatus(msg.message);
  }
  if (msg.type === 'scrape_complete') {
    refreshReportBtn();
  }
});

checkState();
refreshReportBtn();
