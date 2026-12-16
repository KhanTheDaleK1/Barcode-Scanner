/* AuraScan — Client Application Logic */

// Pure, testable history helpers (exposed on globalThis for tests).
function filterHistory(items, query) {
  const list = Array.isArray(items) ? items : [];
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return list.slice();
  return list.filter((item) =>
    String(item?.title ?? '').toLowerCase().includes(q) ||
    String(item?.barcode ?? '').toLowerCase().includes(q)
  );
}

function escapeCSVField(value) {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function historyToCSV(items) {
  const list = Array.isArray(items) ? items : [];
  const header = 'Barcode,Title,Creator,Type,Date,Time';
  const rows = list.map((item) => [
    item?.barcode, item?.title, item?.creator, item?.type, item?.date, item?.timestamp
  ].map(escapeCSVField).join(','));
  return [header, ...rows].join('\n');
}

function historyToJSON(items) {
  return JSON.stringify(Array.isArray(items) ? items : [], null, 2);
}

globalThis.__aurascanHistoryHelpers = { filterHistory, historyToCSV, historyToJSON };

document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const startScanBtn = document.getElementById('start-scan-btn');
  const stopScanBtn = document.getElementById('stop-scan-btn');
  const cameraSelect = document.getElementById('camera-select');
  const scannerOverlay = document.getElementById('scanner-overlay');
  const scannerFallback = document.getElementById('scanner-fallback');
  const scannerPulse = document.getElementById('scanner-pulse');
  const scanStatusText = document.getElementById('scan-status-text');
  
  const manualLookupForm = document.getElementById('manual-lookup-form');
  const manualBarcodeInput = document.getElementById('manual-barcode-input');
  
  const resultPlaceholder = document.getElementById('result-placeholder');
  const resultLoader = document.getElementById('result-loader');
  const loaderStatusMsg = document.getElementById('loader-status-msg');
  const resultCard = document.getElementById('result-card');
  
  const mediaCover = document.getElementById('media-cover');
  const mediaCoverFallback = document.getElementById('media-cover-fallback');
  const fallbackMediaIcon = document.getElementById('fallback-media-icon');
  const mediaTypeBadge = document.getElementById('media-type-badge');
  const mediaSourceBadge = document.getElementById('media-source-badge');
  const mediaTitle = document.getElementById('media-title');
  const mediaSubtitle = document.getElementById('media-subtitle');
  const mediaCreatorLabel = document.getElementById('media-creator-label');
  const mediaCreator = document.getElementById('media-creator');
  const mediaPublisher = document.getElementById('media-publisher');
  const mediaReleaseDate = document.getElementById('media-release-date');
  const mediaBarcode = document.getElementById('media-barcode');
  const mediaDescription = document.getElementById('media-description');
  const dynamicExtraInfo = document.getElementById('dynamic-extra-info');
  
  const historyList = document.getElementById('history-list');
  const historyEmptyMsg = document.getElementById('history-empty-msg');
  const clearHistoryBtn = document.getElementById('clear-history-btn');
  const exportCsvBtn = document.getElementById('export-csv-btn');
  const exportJsonBtn = document.getElementById('export-json-btn');
  const historySearchInput = document.getElementById('history-search-input');
  
  const installBtn = document.getElementById('install-btn');
  const pwaStatus = document.getElementById('pwa-status');

  // App State
  let html5Qrcode = null;
  let scannerActive = false;
  let history = JSON.parse(localStorage.getItem('aurascan_history') || '[]');
  let deferredInstallPrompt = null;
  let audioContext = null;

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const formatPrice = (price) => {
    const n = Number(price);
    return Number.isFinite(n) ? n.toFixed(2) : 'N/A';
  };

  // Initialize App
  initPWA();
  renderHistory();
  setupAudio();
  
  // Register Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js')
      .then(reg => {
        console.log('[PWA] Service Worker registered successfully.');
        pwaStatus.textContent = 'Offline Ready';
        pwaStatus.classList.remove('offline');
      })
      .catch(err => {
        console.error('[PWA] Service Worker registration failed:', err);
        pwaStatus.textContent = 'Online Only';
        pwaStatus.classList.add('offline');
      });
  }

  // Monitor Network Status
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);

  function updateOnlineStatus() {
    if (navigator.onLine) {
      pwaStatus.textContent = 'Offline Ready';
      pwaStatus.classList.remove('offline');
    } else {
      pwaStatus.textContent = 'Offline (Limited)';
      pwaStatus.classList.add('offline');
    }
  }
  updateOnlineStatus();

  // PWA Install Event Handler
  function initPWA() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      installBtn.classList.remove('hidden');
    });

    installBtn.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const { outcome } = await deferredInstallPrompt.userChoice;
        console.log(`[PWA] Install prompt outcome: ${outcome}`);
        deferredInstallPrompt = null;
        installBtn.classList.add('hidden');
      }
    });

    window.addEventListener('appinstalled', () => {
      console.log('[PWA] AuraScan was installed successfully!');
      installBtn.classList.add('hidden');
    });
  }

  // Web Audio Synth for Haptic Sounds
  function setupAudio() {
    // Audio Context will start on first user interaction
    const initAudio = () => {
      if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioContext && audioContext.state === 'suspended') {
        audioContext.resume();
      }
    };
    document.body.addEventListener('click', initAudio, { once: true });
    document.body.addEventListener('touchstart', initAudio, { once: true });
  }

  function playSound(type) {
    if (!audioContext) return;
    
    try {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      
      osc.connect(gain);
      gain.connect(audioContext.destination);

      const now = audioContext.currentTime;

      if (type === 'success') {
        // High pleasant chirp
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now); // A5 note
        osc.frequency.exponentialRampToValueAtTime(1200, now + 0.1);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
        osc.start(now);
        osc.stop(now + 0.12);
        
        // Haptic feedback
        if ('vibrate' in navigator) {
          navigator.vibrate(80);
        }
      } else if (type === 'error') {
        // Low dual buzz
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(150, now);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
        osc.start(now);
        osc.stop(now + 0.2);
        
        // Haptic feedback
        if ('vibrate' in navigator) {
          navigator.vibrate([100, 50, 100]);
        }
      }
    } catch (e) {
      console.warn('Audio synth play error:', e);
    }
  }

  // Scanner controls setup
  async function initializeScanner() {
    if (html5Qrcode) return;
    
    html5Qrcode = new Html5Qrcode("reader");
    
    try {
      const devices = await Html5Qrcode.getCameras();
      cameraSelect.innerHTML = '';
      
      if (devices && devices.length > 0) {
        devices.forEach((device) => {
          const option = document.createElement('option');
          option.value = device.id;
          option.textContent = device.label || `Camera ${cameraSelect.childElementCount + 1}`;
          
          // Auto select back camera if available
          if (device.label.toLowerCase().includes('back') || device.label.toLowerCase().includes('environment')) {
            option.selected = true;
          }
          cameraSelect.appendChild(option);
        });
        cameraSelect.disabled = false;
      } else {
        cameraSelect.innerHTML = '<option value="">No cameras detected</option>';
        cameraSelect.disabled = true;
      }
    } catch (err) {
      console.error('Failed to get cameras:', err);
      cameraSelect.innerHTML = '<option value="">Camera access blocked</option>';
      cameraSelect.disabled = true;
    }
  }

  // Start Scanner
  async function startScanner() {
    await initializeScanner();
    
    const cameraId = cameraSelect.value;
    if (!cameraId) {
      alert('Please select a camera or ensure camera permissions are granted.');
      return;
    }

    scannerActive = true;
    scannerFallback.classList.add('hidden');
    scannerOverlay.style.display = 'block';
    stopScanBtn.classList.remove('hidden');
    startScanBtn.classList.add('hidden');
    
    scannerPulse.className = 'pulse-indicator active';
    scanStatusText.textContent = 'Scanner active';

    // Scanner Config
    const config = {
      fps: 15,
      qrbox: (width, height) => {
        // Wider aspect box optimized for 1D barcodes
        const boxWidth = Math.min(width * 0.8, 400);
        const boxHeight = Math.min(height * 0.4, 150);
        return { width: boxWidth, height: boxHeight };
      },
      aspectRatio: 1.333333
    };

    try {
      await html5Qrcode.start(
        cameraId,
        config,
        async (decodedText, decodedResult) => {
          // Success Callback
          console.log(`[Barcode Scanned] Code: ${decodedText}`, decodedResult);
          stopScanner();
          await lookupBarcode(decodedText);
        },
        (errorMessage) => {
          // Verbose log filter out to avoid flooding console
        }
      );
    } catch (err) {
      console.error('Failed to start camera:', err);
      alert('Unable to access selected camera. Please check browser permissions.');
      stopScanner();
    }
  }

  // Stop Scanner
  function stopScanner() {
    if (!html5Qrcode || !scannerActive) return;
    
    html5Qrcode.stop().then(() => {
      scannerActive = false;
      scannerFallback.classList.remove('hidden');
      scannerOverlay.style.display = 'none';
      stopScanBtn.classList.add('hidden');
      startScanBtn.classList.remove('hidden');
      scannerPulse.className = 'pulse-indicator';
      scanStatusText.textContent = 'Scanner Offline';
    }).catch(err => {
      console.error('Failed to stop camera:', err);
    });
  }

  // Look Up Barcode Metadata
  async function lookupBarcode(barcode) {
    // Show Loader UI
    resultPlaceholder.classList.add('hidden');
    resultCard.classList.add('hidden');
    resultLoader.classList.remove('hidden');
    loaderStatusMsg.textContent = `Searching databases for ${barcode}...`;
    
    scannerPulse.className = 'pulse-indicator loading';
    scanStatusText.textContent = 'Searching...';

    try {
      const response = await fetch(`/api/lookup/${encodeURIComponent(barcode)}`);
      const data = await response.json();

      if (response.ok && data.success) {
        playSound('success');
        displayResult(data);
        addToHistory(data);
      } else {
        playSound('error');
        displayError(data.error || 'Metadata lookup failed.');
      }
    } catch (err) {
      console.error('Lookup request error:', err);
      playSound('error');
      displayError('Network error or server unreachable. Please check connection.');
    } finally {
      scannerPulse.className = scannerActive ? 'pulse-indicator active' : 'pulse-indicator';
      scanStatusText.textContent = scannerActive ? 'Scanner active' : 'Scanner Offline';
    }
  }  // Display Metadata Card
  function displayResult(data) {
    resultLoader.classList.add('hidden');
    resultPlaceholder.classList.add('hidden');
    resultCard.classList.remove('hidden');

    // Type styling
    mediaTypeBadge.textContent = data.type;
    mediaTypeBadge.setAttribute('data-type', data.type);
    mediaSourceBadge.textContent = data.source;

    // Cover art setup
    if (data.thumbnail) {
      mediaCover.src = data.thumbnail;
      mediaCover.classList.remove('hidden');
      mediaCoverFallback.classList.add('hidden');
    } else {
      mediaCover.classList.add('hidden');
      mediaCoverFallback.classList.remove('hidden');
      
      // Fallback emoji
      let icon = '📦';
      if (data.type === 'book') icon = '📚';
      else if (data.type === 'music') icon = '🎵';
      else if (data.type === 'movie') icon = '🎬';
      else if (data.type === 'game') icon = '🎮';
      
      fallbackMediaIcon.textContent = icon;
    }

    // Backdrop setup for movies
    const mediaBackdrop = document.getElementById('media-backdrop');
    if (mediaBackdrop) {
      if (data.type === 'movie' && data.extra && data.extra.backdrop) {
        const backdropUrl = String(data.extra.backdrop).replace(/['"()\\\s]/g, '');
        mediaBackdrop.style.backgroundImage = backdropUrl.startsWith('https://') ? `url("${backdropUrl}")` : '';
        mediaBackdrop.classList.add('active');
      } else {
        mediaBackdrop.style.backgroundImage = '';
        mediaBackdrop.classList.remove('active');
      }
    }

    // Set textual details
    mediaTitle.textContent = data.title;
    mediaSubtitle.textContent = data.subtitle || '';
    
    // Creator Label details
    let creatorLabel = 'Creator';
    if (data.type === 'book') creatorLabel = 'Author';
    else if (data.type === 'music') creatorLabel = 'Artist';
    else if (data.type === 'movie') creatorLabel = 'Director';
    mediaCreatorLabel.textContent = creatorLabel;
    mediaCreator.textContent = data.creator || 'N/A';

    mediaPublisher.textContent = data.publisher || 'N/A';
    mediaReleaseDate.textContent = data.publishedDate || 'N/A';
    mediaBarcode.textContent = data.barcode;
    mediaDescription.textContent = data.description || 'No description available.';

    // Dynamic Extra Info section based on type
    dynamicExtraInfo.innerHTML = '';
    
    if (data.type === 'book' && data.extra) {
      const ext = data.extra;
      let html = '';
      if (ext.pages) {
        html += `<div class="meta-field"><span class="meta-label">Pages</span><span class="meta-value">${escapeHtml(ext.pages)} pages</span></div>`;
      }
      if (ext.subjects && ext.subjects.length > 0) {
        html += `<div class="meta-field"><span class="meta-label">Subjects</span>
          <div class="subjects-list">
            ${ext.subjects.map(s => `<span class="subject-tag">${escapeHtml(s)}</span>`).join('')}
          </div>
        </div>`;
      }
      if (ext.openLibraryUrl && /^https?:\/\//i.test(String(ext.openLibraryUrl))) {
        html += `<div class="meta-field" style="margin-top:0.75rem">
          <a href="${escapeHtml(ext.openLibraryUrl)}" target="_blank" rel="noopener" class="btn btn-secondary btn-small" style="display:inline-flex">View on Open Library</a>
        </div>`;
      }
      dynamicExtraInfo.innerHTML = html;
    } else if (data.type === 'movie' && data.extra) {
      const ext = data.extra;
      let html = '';
      
      // Render meta badges (Content Rating, Runtime, ratings)
      html += `<div class="meta-badges-row">`;
      if (ext.rated && ext.rated !== 'N/A') {
        html += `<span class="meta-badge">Rated: ${escapeHtml(ext.rated)}</span>`;
      }
      if (ext.runtime) {
        html += `<span class="meta-badge">${escapeHtml(ext.runtime)}</span>`;
      }
      if (ext.tmdbRating) {
        const rating = Number(ext.tmdbRating);
        html += `<span class="meta-badge rating-badge">★ ${Number.isFinite(rating) ? rating.toFixed(1) : escapeHtml(ext.tmdbRating)} (TMDb)</span>`;
      }
      if (ext.imdbRating) {
        html += `<span class="meta-badge rating-badge imdb">★ ${escapeHtml(ext.imdbRating)} (IMDb)</span>`;
      }
      // Check Rotten Tomatoes
      const rtRating = ext.ratings?.find(r => r.Source === 'Rotten Tomatoes')?.Value;
      if (rtRating) {
        html += `<span class="meta-badge rating-badge rt">🍅 ${escapeHtml(rtRating)}</span>`;
      }
      html += `</div>`;

      // Genres
      if (ext.genres && ext.genres.length > 0) {
        html += `<div class="meta-field" style="margin-top: 0.75rem">
          <span class="meta-label">Genres</span>
          <div class="subjects-list">
            ${ext.genres.map(g => `<span class="subject-tag">${escapeHtml(g)}</span>`).join('')}
          </div>
        </div>`;
      }

      // Cast List
      if (ext.cast && ext.cast.length > 0) {
        html += `<div class="meta-field" style="margin-top: 0.75rem">
          <span class="meta-label">Cast</span>
          <span class="meta-value">${escapeHtml(ext.cast.join(', '))}</span>
        </div>`;
      }

      // Box Office
      if (ext.boxOffice && ext.boxOffice !== 'N/A') {
        html += `<div class="meta-field" style="margin-top: 0.75rem">
          <span class="meta-label">Box Office</span>
          <span class="meta-value">${escapeHtml(ext.boxOffice)}</span>
        </div>`;
      }

      // Offers
      if (ext.offers && ext.offers.length > 0) {
        html += `<h4 style="margin-top: 1.25rem">Available Offers</h4><div class="offers-list">`;
        ext.offers.forEach(o => {
          const offerLink = /^https?:\/\//i.test(String(o.link || '')) ? escapeHtml(o.link) : '#';
          html += `
            <div class="offer-item">
              <span class="offer-merchant">${escapeHtml(o.merchant)}</span>
              <span class="offer-price">$${formatPrice(o.price)}</span>
              <a href="${offerLink}" target="_blank" rel="noopener" class="offer-link">Buy &rarr;</a>
            </div>
          `;
        });
        html += `</div>`;
      }
      
      dynamicExtraInfo.innerHTML = html;
    } else if (data.extra && data.extra.offers && data.extra.offers.length > 0) {
      // Show offers/buying links for general products
      let html = `<h4>Available Offers</h4><div class="offers-list">`;
      data.extra.offers.forEach(o => {
        const offerLink = /^https?:\/\//i.test(String(o.link || '')) ? escapeHtml(o.link) : '#';
        html += `
          <div class="offer-item">
            <span class="offer-merchant">${escapeHtml(o.merchant)}</span>
            <span class="offer-price">$${formatPrice(o.price)}</span>
            <a href="${offerLink}" target="_blank" rel="noopener" class="offer-link">Buy &rarr;</a>
          </div>
        `;
      });
      html += `</div>`;
      dynamicExtraInfo.innerHTML = html;
    }
  }

  // Display Error State
  function displayError(message) {
    resultLoader.classList.add('hidden');
    resultCard.classList.add('hidden');
    resultPlaceholder.classList.remove('hidden');
    
    const isRateLimit = message.toLowerCase().includes('rate limit') || message.toLowerCase().includes('limit exceeded');
    const actionButtonHtml = isRateLimit 
      ? `<button id="error-search-title-btn" class="btn btn-primary btn-small" style="margin-top: 1rem">Search by Title Instead</button>`
      : `<button id="error-retry-btn" class="btn btn-secondary btn-small" style="margin-top: 1rem">Dismiss</button>`;

    resultPlaceholder.innerHTML = `
      <div class="empty-state text-danger">
        <div class="empty-icon" style="color: var(--danger)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        </div>
        <h3>Lookup Failed</h3>
        <p>${escapeHtml(message)}</p>
        ${actionButtonHtml}
      </div>
    `;

    if (isRateLimit) {
      const btn = document.getElementById('error-search-title-btn');
      if (btn) {
        btn.addEventListener('click', () => {
          resetDetailsPanel();
          const tabTitleBtn = document.getElementById('tab-title');
          if (tabTitleBtn) {
            tabTitleBtn.click();
          }
        });
      }
    } else {
      const btn = document.getElementById('error-retry-btn');
      if (btn) {
        btn.addEventListener('click', () => {
          resetDetailsPanel();
        });
      }
    }
  }

  function resetDetailsPanel() {
    resultPlaceholder.classList.remove('hidden');
    resultCard.classList.add('hidden');
    resultLoader.classList.add('hidden');
    
    resultPlaceholder.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon animate-float">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
            <line x1="12" y1="22.08" x2="12" y2="12" />
          </svg>
        </div>
        <h3>Scan a barcode to view info</h3>
        <p>Use the camera viewfinder or enter a barcode digits manually to lookup book, movie, music, or product details.</p>
      </div>
    `;
  }

  // History Functions
  function addToHistory(item) {
    // Remove if duplicate exists
    history = history.filter(h => h.barcode !== item.barcode);
    
    // Add to front of history list
    history.unshift({
      barcode: item.barcode,
      title: item.title,
      creator: item.creator,
      type: item.type,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      date: new Date().toLocaleDateString([], { month: 'short', day: 'numeric' }),
      data: item // store full data payload for instant offline re-view
    });

    // Limit to 20 items
    if (history.length > 20) {
      history.pop();
    }

    localStorage.setItem('aurascan_history', JSON.stringify(history));
    const searchInput = document.getElementById('history-search-input');
    renderHistory(searchInput ? searchInput.value.trim() : '');
  }

  function setExportVisibility(visible) {
    [exportCsvBtn, exportJsonBtn].forEach(btn => {
      if (!btn) return;
      btn.classList.toggle('hidden', !visible);
    });
  }

  function renderHistory(filter = '') {
    const filteredHistory = filterHistory(history, filter);

    if (filteredHistory.length === 0) {
      historyList.innerHTML = filter ? '<li class="history-empty">No matching items found.</li>' : '<li class="history-empty" id="history-empty-msg">No recently scanned items.</li>';
      clearHistoryBtn.classList.add('hidden');
      setExportVisibility(false);
      return;
    }

    clearHistoryBtn.classList.remove('hidden');
    setExportVisibility(true);
    historyList.innerHTML = '';

    filteredHistory.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'history-item';
      
      let emoji = '📦';
      if (item.type === 'book') emoji = '📚';
      else if (item.type === 'music') emoji = '🎵';
      else if (item.type === 'movie') emoji = '🎬';
      else if (item.type === 'game') emoji = '🎮';
      
      li.innerHTML = `
        <div class="history-media-icon">${emoji}</div>
        <div class="history-info">
          <span class="history-title">${escapeHtml(item.title)}</span>
          <span class="history-meta">
            <span>${escapeHtml(item.creator && item.creator !== 'N/A' ? item.creator : String(item.type || 'item').toUpperCase())}</span>
            <span>${escapeHtml(item.date)} • ${escapeHtml(item.timestamp)}</span>
          </span>
        </div>
        <button class="history-delete-btn" title="Remove scan">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 1rem; height: 1rem;">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
      `;

      // Event listener for loading details on click
      li.addEventListener('click', (e) => {
        // Prevent trigger if clicking delete button
        if (e.target.closest('.history-delete-btn')) return;
        displayResult(item.data);
      });

      // Event listener for deleting item
      const deleteBtn = li.querySelector('.history-delete-btn');
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        // find index in original history array
        const originalIndex = history.findIndex(h => h === item);
        if (originalIndex !== -1) {
            history.splice(originalIndex, 1);
            localStorage.setItem('aurascan_history', JSON.stringify(history));
            const searchInput = document.getElementById('history-search-input');
            renderHistory(searchInput ? searchInput.value.trim() : '');
        }
      });

      historyList.appendChild(li);
    });
  }

  // Clear History
  clearHistoryBtn.addEventListener('click', () => {
    if (confirm('Are you sure you want to clear your scanning history?')) {
      history = [];
      localStorage.setItem('aurascan_history', JSON.stringify(history));
      renderHistory();
      resetDetailsPanel();
    }
  });

  // History export (respects the active search filter; no-op when empty)
  function downloadHistory(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportFilteredHistory(kind) {
    const query = historySearchInput ? historySearchInput.value.trim() : '';
    const filtered = filterHistory(history, query);
    if (filtered.length === 0) return;
    if (kind === 'json') {
      downloadHistory(historyToJSON(filtered), 'aurascan-history.json', 'application/json');
    } else {
      downloadHistory(historyToCSV(filtered), 'aurascan-history.csv', 'text/csv;charset=utf-8');
    }
  }

  if (exportCsvBtn) exportCsvBtn.addEventListener('click', () => exportFilteredHistory('csv'));
  if (exportJsonBtn) exportJsonBtn.addEventListener('click', () => exportFilteredHistory('json'));

  if (historySearchInput) {
    historySearchInput.addEventListener('input', () => {
      renderHistory(historySearchInput.value.trim());
    });
  }

  // Event Listeners
  startScanBtn.addEventListener('click', () => {
    startScanner();
  });

  stopScanBtn.addEventListener('click', () => {
    stopScanner();
  });

  cameraSelect.addEventListener('change', () => {
    if (scannerActive) {
      stopScanner();
      // Short timeout to let the camera release before starting again
      setTimeout(() => startScanner(), 300);
    }
  });

  // Manual Lookup Submit
  manualLookupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    let barcode = manualBarcodeInput.value.trim();
    const isCustom = barcode.startsWith('tmdb_') || barcode.startsWith('mb_');
    if (!isCustom) {
      barcode = barcode.replace(/[^0-9]/g, '');
    }
    
    if (barcode) {
      if (scannerActive) {
        stopScanner();
      }
      manualBarcodeInput.value = '';
      await lookupBarcode(barcode);
    }
  });

  // Tab switching logic
  const tabBarcode = document.getElementById('tab-barcode');
  const tabTitle = document.getElementById('tab-title');
  const titleSearchForm = document.getElementById('title-search-form');
  const titleQueryInput = document.getElementById('title-query-input');
  const titleTypeSelect = document.getElementById('title-type-select');
  const searchResultsContainer = document.getElementById('search-results-container');
  const searchResultsList = document.getElementById('search-results-list');

  if (tabBarcode && tabTitle) {
    tabBarcode.addEventListener('click', () => {
      tabBarcode.classList.add('active');
      tabTitle.classList.remove('active');
      manualLookupForm.classList.remove('hidden');
      titleSearchForm.classList.add('hidden');
      searchResultsContainer.classList.add('hidden');
    });

    tabTitle.addEventListener('click', () => {
      tabTitle.classList.add('active');
      tabBarcode.classList.remove('active');
      manualLookupForm.classList.add('hidden');
      titleSearchForm.classList.remove('hidden');
      if (searchResultsList && searchResultsList.children.length > 0) {
        searchResultsContainer.classList.remove('hidden');
      }
    });
  }

  // Title Search Form submit handler
  if (titleSearchForm) {
    titleSearchForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const query = titleQueryInput.value.trim();
      const mediaType = titleTypeSelect.value;
      
      if (!query) return;

      // Show searching loader in main panel
      resultPlaceholder.classList.add('hidden');
      resultCard.classList.add('hidden');
      resultLoader.classList.remove('hidden');
      loaderStatusMsg.textContent = `Searching for "${query}"...`;

      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&type=${mediaType}`);
        const data = await res.json();

        if (res.ok && data.success) {
          renderSearchResults(data.results);
          resetDetailsPanel();
        } else {
          alert(data.error || 'Search failed.');
          resetDetailsPanel();
        }
      } catch (err) {
        console.error('Search request error:', err);
        alert('Failed to connect to search database.');
        resetDetailsPanel();
      }
    });
  }

  // Render search results
  function renderSearchResults(results) {
    if (!searchResultsList) return;
    searchResultsList.innerHTML = '';
    
    if (!results || results.length === 0) {
      searchResultsList.innerHTML = '<li class="history-empty">No results found. Try a different title.</li>';
      searchResultsContainer.classList.remove('hidden');
      return;
    }

    searchResultsContainer.classList.remove('hidden');

    results.forEach(item => {
      const li = document.createElement('li');
      li.className = 'result-search-item';
      
      let emoji = '📦';
      if (item.type === 'book') emoji = '📚';
      else if (item.type === 'music') emoji = '🎵';
      else if (item.type === 'movie') emoji = '🎬';

      let imgHtml = `<div class="result-search-fallback">${emoji}</div>`;
      if (item.thumbnail && /^https?:\/\//i.test(String(item.thumbnail))) {
        imgHtml = `<img class="result-search-img" src="${escapeHtml(item.thumbnail)}" alt="${escapeHtml(item.title)}">`;
      }

      li.innerHTML = `
        ${imgHtml}
        <div class="result-search-info">
          <span class="result-search-title">${escapeHtml(item.title)}</span>
          <span class="result-search-creator">${escapeHtml(item.creator)} • ${escapeHtml(item.publishedDate)}</span>
        </div>
        <span class="result-search-source badge badge-outline">${escapeHtml(item.source)}</span>
      `;

      li.addEventListener('click', async () => {
        if (scannerActive) {
          stopScanner();
        }
        await lookupBarcode(item.barcode);
      });

      searchResultsList.appendChild(li);
    });
  }

  // Try to pre-initialize the camera dropdown list quietly on load
  initializeScanner().catch(err => console.log('Silent camera init:', err));
});
