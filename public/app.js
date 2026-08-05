"use strict";

const root = document.getElementById('root');
const PLACEHOLDER_IMG = 'https://placehold.co/300x420/141722/ff7a00?text=No+Image';

const CATALOG_LABELS = {
    all: 'Новые релизы',
    ongoing: 'Онгоинги',
    movie: 'Фильмы',
    completed: 'Завершённые',
};

const LS_SEARCH = 'anibest:search';
const LS_WATCH = 'anibest:watch';
const LS_FAVORITES = 'anibest:favorites';
const LS_CONTINUE = 'anibest:continue';
let autoplayTimer = null;
let autoplayCountdown = 5;
let autoplayNextOrdinal = null;
let currentTitleId = null;
let lastSavedSec = -1;
let currentEpisodes = [];

function saveSearch(q) {
    localStorage.setItem(LS_SEARCH, q);
    const hi = document.getElementById('searchInput');
    if (hi) hi.value = q;
}

function saveWatchState() {
    if (!currentTitleId || !player.current || !player.video) return;
    const time = Math.max(0, Math.floor(player.video.currentTime));
    localStorage.setItem(LS_WATCH, JSON.stringify({ id: currentTitleId, ordinal: player.current.ordinal, time }));
}

function maybeSaveWatch() {
    const s = Math.floor(player.video.currentTime);
    if (s === lastSavedSec) return;
    lastSavedSec = s;
    saveWatchState();
}

// Helpers
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function posterUrl(release) {
    return release.poster || PLACEHOLDER_IMG;
}

function titleOf(release) {
    return release.names.ru || release.names.en || release.names.alternative || release.alias;
}

async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec % 60);
    const m = Math.floor((sec / 60) % 60);
    const h = Math.floor(sec / 3600);
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
        : `${m}:${String(s).padStart(2, '0')}`;
}

// Player State
const player = {
    video: null,
    episodes: [],
    current: null,
    quality: 'fhd',
    currentSrc: '',
    isHls: false,
    hls: null,
    controlsVisible: true,
    hideTimer: undefined,
};

function teardownPlayer() {
    window.clearTimeout(player.hideTimer);
    player.hideTimer = undefined;
    if (player.hls) {
        player.hls.destroy();
        player.hls = null;
    }
    if (player.video) {
        player.video.pause();
        player.video.removeAttribute('src');
        player.video.load();
    }
    player.current = null;
}

const I = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86a1 1 0 0 0-1.5.86z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 5V1L7 6l5 5V7c3.3 0 6 2.7 6 6s-2.7 6-6 6-6-2.7-6-6H4c0 4.4 3.6 8 8 8s8-3.6 8-8-3.6-8-8-8z"/><path d="M12 5h0" fill="none"/></svg>',
    forward: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 5V1l5 5-5 5V7c-3.3 0-6 2.7-6 6s2.7 6 6 6 6-2.7 6-6h2c0 4.4-3.6 8-8 8s-8-3.6-8-8 3.6-8 8-8z"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6z"/><path d="M20 6v12l-9-6z"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2z"/><path d="M4 6v12l9-6z"/></svg>',
    volume: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16 8.8a5 5 0 0 1 0 6.4M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    mute: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    fullscreen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
    pip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="8" width="10" height="12" rx="1"/><rect x="14" y="4" width="10" height="6" rx="1"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
};

function playerHtml() {
    return `
  <div class="player-box" id="playerBox" hidden>
    <div class="player-header">
      <div class="ep-label" id="epLabel">Загрузка...</div>
      <button class="btn-fav" id="btnFav" onclick="toggleFavorite()" aria-label="В избранное" title="В избранное">☆</button>
    </div>
    <div class="video-wrap" id="videoWrap">
      <video id="videoEl" preload="metadata" playsinline></video>
      <div class="player-overlay" id="playerOverlay">
        <div class="spinner" id="playerSpinner" hidden></div>
        <button class="big-play" id="bigPlay" aria-label="Воспроизведение">${I.play}</button>
      </div>
      <div id="autoplayOverlay" class="autoplay-overlay" hidden>
        <div class="autoplay-box">
          <h3>Следующая серия через <span id="autoplayCount">5</span></h3>
          <p>Автовоспроизведение следующего эпизода</p>
          <div class="autoplay-actions">
            <button class="btn-cancel" onclick="cancelAutoplay()">Отмена</button>
            <button class="btn-watch" onclick="startAutoplayNow()">Смотреть сейчас</button>
          </div>
        </div>
      </div>
      <div class="ctrl" id="playerControls">
        <div class="seek-row">
          <input type="range" id="seekEl" class="seek" min="0" max="1000" step="1" value="0" aria-label="Перемотка" />
          <div class="time" id="timeEl">0:00 / 0:00</div>
        </div>
        <div class="ctrl-row">
          <button class="c-btn" data-act="play" id="btnPlay" aria-label="Воспроизведение">${I.play}</button>
          <button class="c-btn" data-act="back10" aria-label="Назад 10 сек">${I.back}</button>
          <button class="c-btn" data-act="fwd10" aria-label="Вперёд 10 сек">${I.forward}</button>
          <button class="c-btn vol-btn" data-act="mute" id="btnMute" aria-label="Звук">${I.volume}</button>
          <input type="range" id="volEl" class="vol" min="0" max="100" step="1" value="100" aria-label="Громкость" />
          <span class="filler"></span>
          <button class="skip-btn" id="skipIntro" hidden>Пропустить опенинг</button>
          <button class="skip-btn" id="skipEnding" hidden>Пропустить эндинг</button>
          <button class="c-btn" id="epPrev" aria-label="Предыдущий эпизод">${I.prev}</button>
          <button class="c-btn" id="epNext" aria-label="Следующий эпизод">${I.next}</button>
          <div class="menu-wrap" id="speedMenu">
            <button class="c-btn menu-toggle" data-menu="speed">1×</button>
            <div class="menu" data-menu="speed">
              <button data-val="0.5">0.5×</button><button data-val="0.75">0.75×</button>
              <button data-val="1" class="active">1×</button><button data-val="1.25">1.25×</button>
              <button data-val="1.5">1.5×</button><button data-val="2">2×</button>
            </div>
          </div>
          <div class="menu-wrap" id="qualityMenu">
            <button class="c-btn menu-toggle" data-menu="quality">auto</button>
            <div class="menu" data-menu="quality" id="qualityItems"></div>
          </div>
          <button class="c-btn" data-act="fullscreen" id="btnFs" aria-label="На весь экран">${I.fullscreen}</button>
          <button class="c-btn" id="btnPiP" aria-label="Картинка в картинке" onclick="togglePictureInPicture()" title="Картинка в картинке">${I.pip}</button>
        </div>
      </div>
    </div>
  </div>`;
}

function qualityLabel(q) {
    return q === 'auto' ? 'Авто' : q === 'fhd' ? '1080p' : q === 'hd' ? '720p' : '480p';
}

function renderQualityMenu() {
    const menu = document.getElementById('qualityItems');
    if (!menu) return;
    menu.innerHTML = [
        ['auto', 'Авто'],
        ['fhd', '1080p'],
        ['hd', '720p'],
        ['sd', '480p'],
    ].map(([v, label]) => {
        const active = player.quality === v ? ' active' : '';
        return `<button data-val="${v}" class="${active.trim()}">${label}</button>`;
    }).join('');
}

function qualityUrl(ep, q) {
    if (q === 'auto') return ep.qualities.fhd || ep.qualities.hd || ep.qualities.sd;
    return ep.qualities[q] || ep.qualities.fhd || ep.qualities.hd || ep.qualities.sd;
}

function loadSource(url) {
    player.currentSrc = url;
    if (player.hls) {
        player.hls.destroy();
        player.hls = null;
    }
    if (typeof Hls !== 'undefined' && Hls.isSupported()) {
        player.isHls = true;
        player.hls = new Hls({ enableWorker: true, maxBufferLength: 30 });
        player.hls.attachMedia(player.video);
        player.hls.loadSource(url);
    } else {
        player.isHls = false;
        player.video.src = url;
    }
    void player.video.play().catch(() => { });
}

function setActiveEpisodeBtn(ordinal) {
    document.querySelectorAll('.episode-card').forEach((b) => b.classList.remove('active'));
    document.querySelector(`.episode-card[data-ordinal="${ordinal}"]`)?.classList.add('active');
}

function updateSkipButtons() {
    const t = player.video.currentTime;
    const skipIntro = document.getElementById('skipIntro');
    const skipEnding = document.getElementById('skipEnding');
    if (!skipIntro || !skipEnding) return;
    const ep = player.current;
    if (ep?.opening && t >= ep.opening.start && t <= ep.opening.end) skipIntro.hidden = false;
    else skipIntro.hidden = true;
    if (ep?.ending && t >= ep.ending.start && t <= ep.ending.end) skipEnding.hidden = false;
    else skipEnding.hidden = true;
}

function playEpisode(ep) {
    player.episodes = currentEpisodes;
    player.current = ep;
    setActiveEpisodeBtn(ep.ordinal);

    const box = document.getElementById('playerBox');
    if (box) box.hidden = false;
    
    const epLabel = document.getElementById('epLabel');
    if (epLabel) epLabel.textContent = ep.name ? `Серия ${ep.ordinal} — ${ep.name}` : `Серия ${ep.ordinal}`;

    updateEpisodeNav();
    const url = qualityUrl(ep, player.quality);
    if (url) loadSource(url);
    lastSavedSec = -1;
    saveWatchState();
    // Save continue watching state
    const titleData = document.querySelector('.title-main h1');
    const titleName = titleData ? titleData.textContent : '';
    saveContinueState(currentTitleId, titleName, document.querySelector('.poster-frame img')?.src || '', ep.ordinal, 0, ep.duration || 0);
    box?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateEpisodeNav() {
    const idx = currentEpisodes.findIndex((x) => x.ordinal === player.current?.ordinal);
    const prev = document.getElementById('epPrev');
    const next = document.getElementById('epNext');
    if (prev) prev.disabled = idx <= 0;
    if (next) next.disabled = idx < 0 || idx >= currentEpisodes.length - 1;
}

function goEpisode(delta) {
    const idx = currentEpisodes.findIndex((x) => x.ordinal === player.current?.ordinal);
    const target = currentEpisodes[idx + delta];
    if (target) playEpisode(target);
}

function togglePlay() {
    if (player.video.paused) void player.video.play().catch(() => { });
    else player.video.pause();
}

function seekBy(delta) {
    player.video.currentTime = Math.max(0, Math.min(player.video.duration || 0, player.video.currentTime + delta));
}

function toggleMute() {
    player.video.muted = !player.video.muted;
    const vol = document.getElementById('volEl');
    if (player.video.muted) {
        if (vol) { vol.value = '0'; vol.style.setProperty('--v', '0%'); }
        document.getElementById('btnMute').innerHTML = I.mute;
    } else {
        if (vol) { vol.value = String(player.video.volume * 100); vol.style.setProperty('--v', `${player.video.volume * 100}%`); }
        document.getElementById('btnMute').innerHTML = I.volume;
    }
}

function toggleFullscreen() {
    const wrap = document.getElementById('videoWrap');
    if (!document.fullscreenElement) void wrap.requestFullscreen?.();
    else void document.exitFullscreen?.();
}

function setControlsVisible(visible) {
    player.controlsVisible = visible;
    const ctrl = document.getElementById('playerControls');
    if (!ctrl) return;
    ctrl.classList.toggle('hide', !visible);
    const wrap = document.getElementById('videoWrap');
    wrap?.classList.toggle('hide-cursor', !visible);
}

function updatePlayIcon() {
    const btn = document.getElementById('btnPlay');
    const big = document.getElementById('bigPlay');
    if (!btn || !big) return;
    btn.innerHTML = player.video.paused ? I.play : I.pause;
    big.innerHTML = player.video.paused ? I.play : I.pause;
}

function setupPlayerHandlers() {
    const wrap = document.getElementById('videoWrap');
    const video = document.getElementById('videoEl');
    if (!wrap || !video) return;
    player.video = video;

    const showControls = () => {
        setControlsVisible(true);
        window.clearTimeout(player.hideTimer);
        player.hideTimer = undefined;
        if (!video.paused) {
            player.hideTimer = window.setTimeout(() => setControlsVisible(false), 2800);
        }
    };

    wrap.addEventListener('mousemove', showControls);
    wrap.addEventListener('touchstart', showControls, { passive: true });

    video.addEventListener('play', () => {
        updatePlayIcon();
        document.getElementById('playerOverlay')?.classList.add('playing');
        window.clearTimeout(player.hideTimer);
        player.hideTimer = window.setTimeout(() => setControlsVisible(false), 2800);
    });

    video.addEventListener('pause', () => {
        updatePlayIcon();
        document.getElementById('playerOverlay')?.classList.remove('playing');
        setControlsVisible(true);
        saveWatchState();
    });

    video.addEventListener('ended', () => saveWatchState());
    video.addEventListener('waiting', () => { document.getElementById('playerSpinner').hidden = false; });
    video.addEventListener('canplay', () => { document.getElementById('playerSpinner').hidden = true; });
    video.addEventListener('playing', () => { document.getElementById('playerSpinner').hidden = true; });
    video.addEventListener('error', () => { document.getElementById('playerSpinner').hidden = true; });

    const seekEl = document.getElementById('seekEl');
    video.addEventListener('loadedmetadata', () => {
        if (seekEl) seekEl.max = String(Math.floor(video.duration || 0));
        updateTime();
    });

    video.addEventListener('timeupdate', () => {
        if (seekEl) seekEl.value = String(Math.floor(video.currentTime));
        updateTime();
        updateSkipButtons();
        maybeSaveWatch();
    });

    video.addEventListener('durationchange', () => updateTime());

    seekEl?.addEventListener('input', () => {
        video.currentTime = Number(seekEl.value);
        updateTime();
    });

    const volEl = document.getElementById('volEl');
    volEl?.addEventListener('input', () => {
        video.volume = Number(volEl.value) / 100;
        video.muted = video.volume === 0;
        volEl.style.setProperty('--v', `${video.volume * 100}%`);
        document.getElementById('btnMute').innerHTML = video.muted || video.volume === 0 ? I.mute : I.volume;
    });

    let lastClick = 0;
    wrap.addEventListener('click', (e) => {
        const t = e.target;
        if (t.closest('.ctrl, .skip-btn, .big-play, .menu-wrap')) return;
        const now = Date.now();
        if (now - lastClick < 300) return;
        lastClick = now;
        togglePlay();
    });

    wrap.addEventListener('dblclick', (e) => {
        const t = e.target;
        if (t.closest('.ctrl, .skip-btn, .big-play, .menu-wrap')) return;
        toggleFullscreen();
    });

    document.querySelectorAll('.menu-toggle').forEach((t) => {
        t.addEventListener('click', (e) => {
            e.stopPropagation();
            const menu = t.closest('.menu-wrap').querySelector('.menu');
            const open = menu.classList.toggle('open');
            document.querySelectorAll('.menu.open').forEach((m) => {
                if (m !== menu) m.classList.remove('open');
            });
            if (open) showControls();
        });
    });

    document.querySelectorAll('.menu').forEach((m) => {
        m.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-val]');
            if (!btn) return;
            const kind = m.dataset.menu || '';
            const val = btn.dataset.val;
            m.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
            const toggle = m.parentElement?.querySelector('.menu-toggle');
            if (kind === 'speed') {
                video.playbackRate = Number(val);
                if (toggle) toggle.textContent = `${Number(val)}×`;
            } else {
                player.quality = val;
                if (toggle) toggle.textContent = qualityLabel(player.quality);
                const ep = player.current;
                if (ep) {
                    const url = qualityUrl(ep, player.quality);
                    if (url && url !== player.currentSrc) {
                        const ct = video.currentTime;
                        const wasPlaying = !video.paused;
                        loadSource(url);
                        video.addEventListener('loadedmetadata', () => { video.currentTime = ct; }, { once: true });
                        if (wasPlaying) video.play().catch(() => { });
                    }
                }
            }
            m.classList.remove('open');
        });
    });

    document.getElementById('bigPlay')?.addEventListener('click', () => {
        if (video.paused) void video.play().catch(() => { });
        else video.pause();
    });

    document.getElementById('btnPlay')?.addEventListener('click', togglePlay);
    document.getElementById('btnMute')?.addEventListener('click', toggleMute);
    document.getElementById('btnFs')?.addEventListener('click', toggleFullscreen);

    document.getElementById('skipIntro')?.addEventListener('click', () => {
        const end = player.current?.opening?.end;
        if (end != null) video.currentTime = end + 0.5;
    });

    document.getElementById('skipEnding')?.addEventListener('click', () => {
        const end = player.current?.ending?.end;
        if (end != null) video.currentTime = Math.min(video.duration || end, end + 0.5);
    });

    document.getElementById('epPrev')?.addEventListener('click', () => goEpisode(-1));
    document.getElementById('epNext')?.addEventListener('click', () => goEpisode(1));

    document.querySelectorAll('[data-act="back10"],[data-act="fwd10"]').forEach((b) => {
        b.addEventListener('click', () => seekBy(b.dataset.act === 'back10' ? -10 : 10));
    });
}

// ===== AUTOPLAY =====
function startAutoplay(countdownSec = 5) {
    autoplayCountdown = countdownSec;
    const overlay = document.getElementById('autoplayOverlay');
    const countEl = document.getElementById('autoplayCount');
    if (!overlay || !countEl) return;
    overlay.hidden = false;
    countEl.textContent = String(autoplayCountdown);
    autoplayTimer = setInterval(() => {
        autoplayCountdown--;
        countEl.textContent = String(autoplayCountdown);
        if (autoplayCountdown <= 0) {
            clearInterval(autoplayTimer);
            autoplayTimer = null;
            overlay.hidden = true;
            triggerAutoplayNext();
        }
    }, 1000);
}

function cancelAutoplay() {
    if (autoplayTimer) { clearInterval(autoplayTimer); autoplayTimer = null; }
    const overlay = document.getElementById('autoplayOverlay');
    if (overlay) overlay.hidden = true;
    autoplayNextOrdinal = null;
}

function startAutoplayNow() {
    cancelAutoplay();
    triggerAutoplayNext();
}

function triggerAutoplayNext() {
    if (!autoplayNextOrdinal) return;
    const idx = currentEpisodes.findIndex((x) => x.ordinal === autoplayNextOrdinal);
    if (idx >= 0 && currentEpisodes[idx]) {
        playEpisode(currentEpisodes[idx]);
    }
    autoplayNextOrdinal = null;
}

function setupAutoplayOnEnd() {
    const video = player.video;
    if (!video) return;
    const handleEnd = () => {
        const idx = currentEpisodes.findIndex((x) => x.ordinal === player.current?.ordinal);
        const nextEp = currentEpisodes[idx + 1];
        if (nextEp) {
            autoplayNextOrdinal = nextEp.ordinal;
            startAutoplay(5);
        }
    };
    video.addEventListener('ended', handleEnd);
    return () => video.removeEventListener('ended', handleEnd);
}

// ===== PICTURE IN PICTURE =====
function togglePictureInPicture() {
    const video = player.video;
    if (!video) return;
    if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
    } else if (video.requestPictureInPicture) {
        video.requestPictureInPicture().catch(() => {});
    }
}

// ===== FAVORITES =====
function getFavorites() {
    try { return new Set(JSON.parse(localStorage.getItem(LS_FAVORITES) || '[]')); } catch { return new Set(); }
}

function saveFavorites(favs) {
    localStorage.setItem(LS_FAVORITES, JSON.stringify(Array.from(favs)));
}

function toggleFavorite() {
    if (!currentTitleId) return;
    const favs = getFavorites();
    if (favs.has(currentTitleId)) favs.delete(currentTitleId); else favs.add(currentTitleId);
    saveFavorites(favs);
    updateFavButton();
}

function updateFavButton() {
    const btn = document.getElementById('btnFav');
    if (!btn || !currentTitleId) return;
    const favs = getFavorites();
    btn.textContent = favs.has(currentTitleId) ? '★' : '☆';
    btn.classList.toggle('fav-active', favs.has(currentTitleId));
}

// Add favorite star to cards
function updateTime() {
    const video = player.video;
    const time = document.getElementById('timeEl');
    if (!time || !video) return;
    const seek = document.getElementById('seekEl');
    if (seek) {
        seek.max = String(Math.floor(video.duration || 0));
        const pct = video.duration > 0 ? (video.currentTime / video.duration) * 100 : 0;
        seek.style.setProperty('--p', `${pct.toFixed(2)}%`);
    }
    time.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
}

function cardHtml(it) {
    const meta = [it.type, it.year].filter(Boolean).join(' · ');
    const badge = it.latestEpisode != null && it.status === 'Онгоинг'
        ? `<span class="ep-badge">${it.latestEpisode} серия</span>` : '';
    const favs = getFavorites();
    const isFav = favs.has(it.id);
    return `<article class="card" data-id="${it.id}" role="button" tabindex="0">
    <div class="poster-wrap">
      <img src="${posterUrl(it)}" alt="${escapeHtml(titleOf(it))}" loading="lazy" />
      <div class="card-hover"><span>${I.play}Смотреть</span></div>
      ${isFav ? '<span class="fav-badge" title="В избранном">★</span>' : ''}
      ${badge}
    </div>
    <div class="info">
      <h3>${escapeHtml(titleOf(it))}</h3>
      ${meta ? `<div class="meta">${escapeHtml(meta)}</div>` : ''}
    </div>
  </article>`;
}

function setActiveNav(type) {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.type === (type ?? null) || (type === null && !btn.dataset.type && !btn.dataset.page));
    });
}

function skeletonGrid(count) {
    return Array.from({ length: count }, () => `<div class="skeleton sk-card"></div>`).join('');
}

function renderGrid(containerId, items) {
    const el = document.getElementById(containerId);
    if (el) el.innerHTML = items.map(cardHtml).join('');
}

function showMessage(text) {
    root.innerHTML = `<div class="page-loading" style="color:#f87171">${escapeHtml(text)}</div>`;
}

// Views
function renderContinueWatching() {
    const continueData = JSON.parse(localStorage.getItem(LS_CONTINUE) || '{}');
    const entries = Object.values(continueData).sort((a, b) => (b.time || 0) - (a.time || 0));
    if (!entries.length) return '';
    const cards = entries.slice(0, 4).map((cw) => {
        const progress = Math.min(100, Math.round(((cw.time || 0) / (cw.duration || 1)) * 100));
        return `<a href="#" class="continue-card" onclick="openTitle(${cw.id}); return false;" title="${escapeHtml(cw.title || '')}">
          <div class="continue-poster">
            <img src="${cw.poster || PLACEHOLDER_IMG}" alt="${escapeHtml(cw.title || '')}" />
            <div class="continue-progress"><div class="continue-progress-fill" style="width:${progress}%"></div></div>
          </div>
          <div class="continue-info">
            <h4>${escapeHtml(cw.title || 'Без названия')}</h4>
            <p>Серия ${cw.episode || '?'} • ${formatTime(cw.time || 0)} / ${formatTime(cw.duration || 0)}</p>
            <span class="btn-small">Продолжить →</span>
          </div>
        </a>`;
    }).join('');
    return `<div class="continue-section"><div class="section-header"><h2 class="section-title">Продолжить просмотр</h2></div><div class="continue-grid">${cards}</div></div>`;
}

function saveContinueState(id, title, poster, episode, time, duration) {
    const data = JSON.parse(localStorage.getItem(LS_CONTINUE) || '{}');
    data[id] = { id, title, poster, episode, time, duration };
    localStorage.setItem(LS_CONTINUE, JSON.stringify(data));
}

async function showHome() {
    teardownPlayer();
    setActiveNav(null);
    root.innerHTML = `<div id="promoHero"></div><div id="continueBlock"></div><div class="section-header"><h2 class="section-title">Новые релизы</h2></div><div class="grid" id="grid"></div>`;
    document.getElementById('grid').innerHTML = skeletonGrid(12);

    try {
        const data = (await fetchJson('/api/updates?limit=30'));
        
        // Render Promo Banner for Top Release
        if (data.length > 0) {
            const featured = data[0];
            document.getElementById('promoHero').innerHTML = `
              <div class="hero-promo">
                <div class="hero-promo-bg" style="background-image: url('${posterUrl(featured)}')"></div>
                <div class="hero-promo-content">
                  <div class="hero-promo-badge">Топ релиз</div>
                  <h2>${escapeHtml(titleOf(featured))}</h2>
                  <p>${escapeHtml(featured.description || 'Новый актуальный релиз с качественным русским дубляжом.')}</p>
                  <button class="btn-primary" onclick="openTitle(${featured.id})">
                    ${I.play} Смотреть сейчас
                  </button>
                </div>
              </div>
            `;
        }

        renderGrid('grid', data);
        document.getElementById('continueBlock').innerHTML = renderContinueWatching();
    } catch (e) {
        showMessage('Не удалось загрузить обновления.');
    }
}

async function showCatalog(type) {
    teardownPlayer();
    setActiveNav(type);
    root.innerHTML = `<div class="section-header"><h2 class="section-title">${CATALOG_LABELS[type]} <span class="count" id="catCount">...</span></h2></div><div class="grid" id="grid"></div>`;
    document.getElementById('grid').innerHTML = skeletonGrid(12);

    try {
        const data = (await fetchJson(`/api/catalog?type=${type}&limit=30`));
        document.getElementById('catCount').textContent = `${data.length}`;
        renderGrid('grid', data);
    } catch (e) {
        showMessage('Не удалось загрузить каталог.');
    }
}

async function openTitle(idOrAlias) {
    teardownPlayer();
    root.innerHTML = '<div class="page-loading"><div class="spinner"></div>Загрузка аниме...</div>';
    
    try {
        const t = (await fetchJson(`/api/title/${encodeURIComponent(idOrAlias)}`));
        if (!t || !t.id) {
            showMessage('Тайтл не найден.');
            return;
        }

        currentTitleId = t.id;
        currentEpisodes = t.episodes;

        const chips = [
            t.year ? { text: String(t.year), cls: '' } : null,
            t.type ? { text: t.type, cls: 'chip-accent' } : null,
            t.status ? { text: t.status, cls: t.status === 'Онгоинг' ? 'chip-ongoing' : 'chip-done' } : null,
            t.season ? { text: t.season, cls: '' } : null,
            t.ageRating ? { text: t.ageRating, cls: '' } : null,
        ].flatMap((c) => (c ? [c] : []));

        const chipsHtml = chips.map((c) => `<span class="chip ${c.cls}">${escapeHtml(c.text)}</span>`).join('');
        const tags = t.genres.map((g) => `<span class="tag">${escapeHtml(g)}</span>`).join('');

        const episodeButtons = t.episodes.length
            ? `<div class="episode-grid">${t.episodes.map((ep) => `
                <button class="episode-card" data-ordinal="${ep.ordinal}">
                  <div class="ep-head">
                    <span class="ep-num">Серия ${ep.ordinal}</span>
                    ${ep.duration ? `<span class="ep-time-pill">${formatTime(ep.duration)}</span>` : ''}
                  </div>
                  <div class="ep-title">${escapeHtml(ep.name || `Эпизод ${ep.ordinal}`)}</div>
                </button>
              `).join('')}</div>`
            : '<p style="color:var(--text-faint)">Эпизоды еще не доступны.</p>';

        root.innerHTML = `
      <div class="hero-backdrop" style="background-image: url('${posterUrl(t)}')"></div>
      <button class="back-btn" data-back>← Назад в каталог</button>
      
      <div class="title-grid">
        <div class="title-sidebar">
          <div class="poster-frame">
            <div class="poster-glow"></div>
            <img src="${posterUrl(t)}" alt="${escapeHtml(titleOf(t))}" />
          </div>

          <button class="btn-primary" style="width:100%" onclick="playEpisode(currentEpisodes[0])">
            ${I.play} Смотреть 1 серию
          </button>

          <div class="info-card">
            <div class="info-row"><span class="label">Год:</span><span class="val">${t.year || '—'}</span></div>
            <div class="info-row"><span class="label">Статус:</span><span class="val">${t.status || '—'}</span></div>
            <div class="info-row"><span class="label">Сезон:</span><span class="val">${t.season || '—'}</span></div>
            <div class="info-row"><span class="label">Возраст:</span><span class="val">${t.ageRating || '—'}</span></div>
          </div>
        </div>

        <div class="title-main">
          <h1>${escapeHtml(titleOf(t))}</h1>
          ${t.names.en ? `<div class="muted-title">${escapeHtml(t.names.en)}</div>` : ''}
          ${chipsHtml ? `<div class="title-meta">${chipsHtml}</div>` : ''}
          ${t.genres.length ? `<div class="tags">${tags}</div>` : ''}
          <div class="desc">${escapeHtml(t.description || 'Описание не добавлено.')}</div>
        </div>
      </div>

      <div class="cinema-section">
        <div class="cinema-header">
          <h2><span>Кинозал</span> • Список серий</h2>
          <span class="ep-count">${t.episodes.length} шт.</span>
        </div>

        ${playerHtml()}

        ${episodeButtons}
      </div>
    `;

        renderQualityMenu();
        setupPlayerHandlers();
    } catch (e) {
        showMessage('Ошибка при загрузке данных аниме.');
    }
}

// Search
function showSearch() {
    teardownPlayer();
    setActiveNav(null);
    root.innerHTML = `
    <div class="section-header"><h2 class="section-title">Поиск по сайту</h2></div>
    <input type="text" id="searchInput2" placeholder="Введите название аниме..." class="search-input" />
    <div class="grid" id="searchGrid" style="margin-top:1.5rem;"></div>
  `;
    const input = document.getElementById('searchInput2');
    if (input) {
        input.value = localStorage.getItem(LS_SEARCH) || '';
        input.focus();
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') void doSearch(input.value);
        });
    }
}

async function doSearch(query) {
    teardownPlayer();
    const headerInput = document.getElementById('searchInput');
    const q = (query ?? headerInput?.value ?? '').trim();
    if (!q) return;
    saveSearch(q);

    root.innerHTML = `<div class="section-header"><h2 class="section-title">Результаты: ${escapeHtml(q)}</h2></div><div class="grid" id="searchGrid"></div>`;
    document.getElementById('searchGrid').innerHTML = skeletonGrid(8);

    try {
        const data = (await fetchJson(`/api/search?q=${encodeURIComponent(q)}&limit=30`));
        renderGrid('searchGrid', data);
    } catch (e) {
        document.getElementById('searchGrid').innerHTML = '<p style="color:#f87171">Ошибка при поиске.</p>';
    }
}

// Global Event Listeners
root.addEventListener('click', (e) => {
    const target = e.target;

    const card = target.closest('.card');
    if (card?.dataset.id) {
        void openTitle(Number(card.dataset.id));
        return;
    }

    if (target.closest('[data-back]')) {
        void showHome();
        return;
    }

    const btn = target.closest('.episode-card');
    if (btn?.dataset.ordinal) {
        const ep = currentEpisodes.find((x) => x.ordinal === Number(btn.dataset.ordinal));
        if (ep) playEpisode(ep);
    }
});

// Close Dropdowns on outside click
document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-wrap')) {
        document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
    }
});

// Header Nav Click
document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
        const page = btn.dataset.page;
        if (page === 'search') {
            showSearch();
            return;
        }
        const type = btn.dataset.type;
        if (!type) void showHome();
        else void showCatalog(type);
    });
});

document.getElementById('searchInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void doSearch(e.target.value);
});

// Restore State
async function resumeWatch(watch) {
    await openTitle(watch.id);
    const ep = currentEpisodes.find((x) => x.ordinal === watch.ordinal) ?? currentEpisodes[0];
    if (!ep) return;
    playEpisode(ep);
    if (watch.time > 5) {
        const v = document.getElementById('videoEl');
        if (v) {
            v.addEventListener('loadedmetadata', () => {
                v.currentTime = watch.time;
                lastSavedSec = Math.floor(watch.time);
            }, { once: true });
        }
    }
}

function restoreState() {
    const savedSearch = localStorage.getItem(LS_SEARCH);
    const hi = document.getElementById('searchInput');
    if (savedSearch && hi) hi.value = savedSearch;

    let watch = null;
    try {
        const raw = JSON.parse(localStorage.getItem(LS_WATCH) || 'null');
        if (raw && typeof raw === 'object' && typeof raw.id === 'number') watch = raw;
    } catch {
        watch = null;
    }

    if (watch && watch.id != null && watch.ordinal != null) {
        void resumeWatch(watch).catch(() => showHome());
    } else {
        void showHome();
    }
}

void restoreState();