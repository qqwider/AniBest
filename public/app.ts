interface Episode {
  id: string;
  ordinal: number;
  name: string | null;
  preview: string;
  duration: number;
  opening: { start: number; end: number } | null;
  ending: { start: number; end: number } | null;
  qualities: { fhd?: string; hd?: string; sd?: string };
}

interface Release {
  id: number;
  alias: string;
  names: { ru: string; en: string; alternative: string | null };
  year: number | null;
  poster: string;
  type: string | null;
  typeValue: string | null;
  season: string | null;
  status: string;
  ageRating: string | null;
  genres: string[];
  latestEpisode: number | null;
}

interface ReleaseDetail extends Release {
  description: string;
  episodes: Episode[];
}

type CatalogType = 'all' | 'movie' | 'ongoing' | 'completed';
type Quality = 'fhd' | 'hd' | 'sd';

declare const Hls: {
  isSupported(): boolean;
  new (config?: Record<string, unknown>): HlsInstance;
};

interface HlsInstance {
  loadSource(u: string): void;
  attachMedia(el: HTMLMediaElement): void;
  destroy(): void;
}

const root = document.getElementById('root')!;
const PLACEHOLDER_IMG = 'https://placehold.co/300x420/151525/7ee787?text=No+Image';

const CATALOG_LABELS: Record<CatalogType, string> = {
  all: 'Новые релизы',
  ongoing: 'Онгоинги',
  movie: 'Фильмы',
  completed: 'Завершённые',
};

// ================= persistence =================
const LS_SEARCH = 'anibest:search';
const LS_WATCH = 'anibest:watch';
let currentTitleId: number | null = null;
let lastSavedSec = -1;

function saveSearch(q: string): void {
  localStorage.setItem(LS_SEARCH, q);
  const hi = document.getElementById('searchInput') as HTMLInputElement | null;
  if (hi) hi.value = q;
}

function saveWatchState(): void {
  if (!currentTitleId || !player.current || !player.video) return;
  const time = Math.max(0, Math.floor(player.video.currentTime));
  localStorage.setItem(LS_WATCH, JSON.stringify({ id: currentTitleId, ordinal: player.current.ordinal, time }));
}

function maybeSaveWatch(): void {
  const s = Math.floor(player.video.currentTime);
  if (s === lastSavedSec) return;
  lastSavedSec = s;
  saveWatchState();
}

// ================= helpers =================
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function posterUrl(release: Release): string {
  return release.poster || PLACEHOLDER_IMG;
}

function titleOf(release: Release): string {
  return release.names.ru || release.names.en || release.names.alternative || release.alias;
}

async function fetchJson<T>(url: string, timeoutMs = 30000): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    const res = await fetch(url, { 
      signal: controller.signal,
      headers: { 'Accept': 'application/json' }
    });
    
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new ApiError(
        `HTTP ${res.status}`,
        errorData.error || errorData.message || 'Request failed',
        res.status
      );
    }
    
    return res.json() as Promise<T>;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError('Request timeout', 'The request took too long', 408);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

// Custom error class for API errors
class ApiError extends Error {
  constructor(
    message: string,
    public userMessage: string = message,
    public statusCode?: number
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
               : `${m}:${String(s).padStart(2, '0')}`;
}

// ================= player =================
interface PlayerState {
  video: HTMLVideoElement;
  episodes: Episode[];
  current: Episode | null;
  quality: Quality | 'auto';
  currentSrc: string;
  isHls: boolean;
  hls: HlsInstance | null;
  controlsVisible: boolean;
  hideTimer: number | undefined;
}

const player: PlayerState = {
  video: null as unknown as HTMLVideoElement,
  episodes: [],
  current: null,
  quality: 'fhd',
  currentSrc: '',
  isHls: false,
  hls: null,
  controlsVisible: true,
  hideTimer: undefined,
};

function teardownPlayer(): void {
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
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 5V1L7 6l5 5V7c3.3 0 6 2.7 6 6s-2.7 6-6 6-6-2.7-6-6H4c0 4.4 3.6 8 8 8s8-3.6 8-8-3.6-8-8-8z"/><path d="M12 5h0" fill="none"/></svg>',
  forward: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 5V1l5 5-5 5V7c-3.3 0-6 2.7-6 6s2.7 6 6 6 6-2.7 6-6h2c0 4.4-3.6 8-8 8s-8-3.6-8-8 3.6-8 8-8z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6z"/><path d="M20 6v12l-9-6z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2z"/><path d="M4 6v12l9-6z"/></svg>',
  volume: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16 8.8a5 5 0 0 1 0 6.4M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  fullscreen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
  exitFull: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/></svg>',
};

function playerHtml(): string {
  return `
  <div class="video-wrap" id="videoWrap">
    <video id="videoEl" preload="metadata" playsinline></video>
    <div class="player-overlay" id="playerOverlay">
      <div class="spinner" id="playerSpinner" hidden></div>
      <button class="big-play" id="bigPlay">${I.play}</button>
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
        <button class="c-btn" id="epPrev" aria-label="Предыдущий эпизод" title="Предыдущий эпизод">${I.prev}</button>
        <button class="c-btn" id="epNext" aria-label="Следующий эпизод" title="Следующий эпизод">${I.next}</button>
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
      </div>
    </div>
  </div>`;
}

function qualityLabel(q: Quality | 'auto'): string {
  return q === 'auto' ? 'Авто' : q === 'fhd' ? '1080p' : q === 'hd' ? '720p' : '480p';
}

function renderQualityMenu(): void {
  const menu = document.getElementById('qualityItems')!;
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

function qualityUrl(ep: Episode, q: Quality | 'auto'): string | undefined {
  if (q === 'auto') return ep.qualities.fhd || ep.qualities.hd || ep.qualities.sd;
  return ep.qualities[q] || ep.qualities.fhd || ep.qualities.hd || ep.qualities.sd;
}

function loadSource(url: string): void {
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
  void player.video.play().catch(() => {});
}

function setActiveEpisodeBtn(ordinal: number): void {
  document.querySelectorAll('.episode-btn').forEach((b) => b.classList.remove('active'));
  document.querySelector(`.episode-btn[data-ordinal="${ordinal}"]`)?.classList.add('active');
}

function updateSkipButtons(): void {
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

function playEpisode(ep: Episode): void {
  player.episodes = currentEpisodes;
  player.current = ep;
  setActiveEpisodeBtn(ep.ordinal);

  const box = document.getElementById('playerBox')!;
  box.hidden = false;
  const epLabel = document.getElementById('epLabel');
  if (epLabel) epLabel.textContent = ep.name ? `Эпизод ${ep.ordinal} — ${ep.name}` : `Эпизод ${ep.ordinal}`;

  updateEpisodeNav();
  const url = qualityUrl(ep, player.quality);
  if (url) loadSource(url);
  lastSavedSec = -1;
  saveWatchState();
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateEpisodeNav(): void {
  const idx = currentEpisodes.findIndex((x) => x.ordinal === player.current?.ordinal);
  const prev = document.getElementById('epPrev') as HTMLButtonElement;
  const next = document.getElementById('epNext') as HTMLButtonElement;
  prev.disabled = idx <= 0;
  next.disabled = idx < 0 || idx >= currentEpisodes.length - 1;
}

function goEpisode(delta: number): void {
  const idx = currentEpisodes.findIndex((x) => x.ordinal === player.current?.ordinal);
  const target = currentEpisodes[idx + delta];
  if (target) playEpisode(target);
}

function togglePlay(): void {
  if (player.video.paused) void player.video.play().catch(() => {});
  else player.video.pause();
}

function seekBy(delta: number): void {
  player.video.currentTime = Math.max(0, Math.min(player.video.duration || 0, player.video.currentTime + delta));
}

function toggleMute(): void {
  player.video.muted = !player.video.muted;
  const vol = document.getElementById('volEl') as HTMLInputElement;
  if (player.video.muted) {
    vol.value = '0';
    vol.style.setProperty('--v', '0%');
    document.getElementById('btnMute')!.innerHTML = I.mute;
  } else {
    vol.value = String(player.video.volume * 100);
    vol.style.setProperty('--v', `${player.video.volume * 100}%`);
    document.getElementById('btnMute')!.innerHTML = I.volume;
  }
}

function toggleFullscreen(): void {
  const wrap = document.getElementById('videoWrap')!;
  if (!document.fullscreenElement) void wrap.requestFullscreen?.();
  else void document.exitFullscreen?.();
}

function setControlsVisible(visible: boolean): void {
  player.controlsVisible = visible;
  const ctrl = document.getElementById('playerControls');
  if (!ctrl) return;
  ctrl.classList.toggle('hide', !visible);
  const wrap = document.getElementById('videoWrap');
  wrap?.classList.toggle('hide-cursor', !visible);
}

function updatePlayIcon(): void {
  const btn = document.getElementById('btnPlay');
  const big = document.getElementById('bigPlay');
  if (!btn || !big) return;
  btn.innerHTML = player.video.paused ? I.play : I.pause;
  big.innerHTML = player.video.paused ? I.play : I.pause;
}

function setupPlayerHandlers(): void {
  const wrap = document.getElementById('videoWrap')!;
  const video = document.getElementById('videoEl') as HTMLVideoElement;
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
    document.getElementById('playerOverlay')!.classList.add('playing');
    window.clearTimeout(player.hideTimer);
    player.hideTimer = window.setTimeout(() => setControlsVisible(false), 2800);
  });
  video.addEventListener('pause', () => {
    updatePlayIcon();
    document.getElementById('playerOverlay')!.classList.remove('playing');
    setControlsVisible(true);
    saveWatchState();
  });

  video.addEventListener('ended', () => saveWatchState());

  video.addEventListener('waiting', () => {
    document.getElementById('playerSpinner')!.hidden = false;
  });
  video.addEventListener('canplay', () => {
    document.getElementById('playerSpinner')!.hidden = true;
  });
  video.addEventListener('playing', () => {
    document.getElementById('playerSpinner')!.hidden = true;
  });
  video.addEventListener('error', () => {
    document.getElementById('playerSpinner')!.hidden = true;
  });

  const seekEl = document.getElementById('seekEl') as HTMLInputElement;
  video.addEventListener('loadedmetadata', () => {
    seekEl.max = String(Math.floor(video.duration || 0));
    updateTime();
  });
  video.addEventListener('timeupdate', () => {
    seekEl.value = String(Math.floor(video.currentTime));
    updateTime();
    updateSkipButtons();
    maybeSaveWatch();
  });
  video.addEventListener('durationchange', () => updateTime());
  video.addEventListener('keydown', (e) => e.preventDefault());

  seekEl.addEventListener('input', () => {
    video.currentTime = Number(seekEl.value);
    updateTime();
  });

  const volEl = document.getElementById('volEl') as HTMLInputElement;
  volEl.addEventListener('input', () => {
    video.volume = Number(volEl.value) / 100;
    video.muted = video.volume === 0;
    volEl.style.setProperty('--v', `${video.volume * 100}%`);
    document.getElementById('btnMute')!.innerHTML = video.muted || video.volume === 0 ? I.mute : I.volume;
  });

  let lastClick = 0;
  wrap.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('.ctrl, .skip-btn, .big-play, .menu-wrap')) return;
    const now = Date.now();
    if (now - lastClick < 300) return;
    lastClick = now;
    togglePlay();
  });
  wrap.addEventListener('dblclick', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('.ctrl, .skip-btn, .big-play, .menu-wrap')) return;
    toggleFullscreen();
  });

  const menuToggles = document.querySelectorAll<HTMLElement>('.menu-toggle');
  menuToggles.forEach((t) => {
    t.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = t.closest('.menu-wrap')!.querySelector<HTMLElement>('.menu')!;
      const open = menu.classList.toggle('open');
      document.querySelectorAll<HTMLElement>('.menu.open').forEach((m) => {
        if (m !== menu) m.classList.remove('open');
      });
      if (open) showControls();
    });
  });

  document.querySelectorAll<HTMLElement>('.menu').forEach((m) => {
    m.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('button[data-val]');
      if (!btn) return;
      const kind = (m.dataset.menu || '') as 'speed' | 'quality';
      const val = btn.dataset.val!;
      m.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      const toggle = m.parentElement?.querySelector<HTMLElement>('.menu-toggle');
      if (kind === 'speed') {
        video.playbackRate = Number(val);
        if (toggle) toggle.textContent = `${Number(val)}×`;
      } else {
        player.quality = val as Quality | 'auto';
        if (toggle) toggle.textContent = qualityLabel(player.quality);
        const ep = player.current;
        if (ep) {
          const url = qualityUrl(ep, player.quality);
          if (url && url !== player.currentSrc) {
            const ct = video.currentTime;
            const wasPlaying = !video.paused;
            loadSource(url);
            video.addEventListener('loadedmetadata', () => {
              video.currentTime = ct;
            }, { once: true });
            if (wasPlaying) video.play().catch(() => {});
          }
        }
      }
      m.classList.remove('open');
    });
  });

  document.getElementById('bigPlay')!.addEventListener('click', () => {
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  });

  document.getElementById('btnPlay')!.addEventListener('click', togglePlay);
  document.getElementById('btnMute')!.addEventListener('click', toggleMute);
  document.getElementById('btnFs')!.addEventListener('click', toggleFullscreen);
  document.getElementById('skipIntro')!.addEventListener('click', () => {
    const end = player.current?.opening?.end;
    if (end != null) video.currentTime = end + 0.5;
  });
  document.getElementById('skipEnding')!.addEventListener('click', () => {
    const end = player.current?.ending?.end;
    if (end != null) video.currentTime = Math.min(video.duration || end, end + 0.5);
  });
  document.getElementById('epPrev')!.addEventListener('click', () => goEpisode(-1));
  document.getElementById('epNext')!.addEventListener('click', () => goEpisode(1));

  document.querySelectorAll<HTMLElement>('[data-act="back10"],[data-act="fwd10"]').forEach((b) => {
    b.addEventListener('click', () => seekBy(b.dataset.act === 'back10' ? -10 : 10));
  });

  document.addEventListener('keydown', (e) => {
    if (boxHidden()) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    switch (e.key) {
      case ' ':
      case 'k':
        e.preventDefault();
        togglePlay();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        seekBy(-10);
        break;
      case 'ArrowRight':
        e.preventDefault();
        seekBy(10);
        break;
      case 'm':
        toggleMute();
        break;
      case 'f':
        toggleFullscreen();
        break;
    }
  });
}

function updateTime(): void {
  const video = player.video;
  const time = document.getElementById('timeEl');
  if (!time) return;
  const seek = document.getElementById('seekEl') as HTMLInputElement | null;
  if (seek) {
    seek.max = String(Math.floor(video.duration || 0));
    const pct = video.duration > 0 ? (video.currentTime / video.duration) * 100 : 0;
    seek.style.setProperty('--p', `${pct.toFixed(2)}%`);
  }
  time.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
}

function boxHidden(): boolean {
  return document.getElementById('playerBox')?.hidden !== false || !player.video;
}

// ================= site rendering =================
function setActiveNav(type: CatalogType | null): void {
  document.querySelectorAll<HTMLElement>('.nav-btn').forEach((btn) => {
    const isActive = btn.dataset.type === (type ?? null) || 
                     (type === null && !btn.dataset.type && !btn.dataset.page);
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
  });
}

function skeletonGrid(count: number): string {
  return Array.from({ length: count }, (_, i) =>
    `<div class="skeleton sk-card" style="animation-delay:${i * 0.05}s" role="status" aria-label="Загрузка...">
      <div class="sk-line"></div>
      <div class="sk-line short"></div>
    </div>`
  ).join('');
}

function cardHtml(it: Release): string {
  const meta = [it.type, it.year].filter(Boolean).join(' · ');
  const badge = it.latestEpisode != null && it.status === 'Онгоинг'
    ? `<span class="ep-badge">${it.latestEpisode} серия</span>` : '';
  const title = escapeHtml(titleOf(it));
  
  return `<article class="card" data-id="${it.id}" 
           role="button" 
           tabindex="0" 
           aria-label="${title}"
           style="animation-delay:${Math.random() * 0.15}s">
    <div class="poster-wrap">
      <img src="${posterUrl(it)}" alt="${title}" loading="lazy" />
      <div class="card-hover">
        <span>
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z"/>
          </svg>
          Смотреть
        </span>
      </div>
      ${badge}
    </div>
    <div class="info">
      <h3>${title}</h3>
      ${meta ? `<div class="meta">${escapeHtml(meta)}</div>` : ''}
    </div>
  </article>`;
}

function renderGrid(containerId: string, items: Release[]): void {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = items.map(cardHtml).join('');
}

function showMessage(text: string, isError = true): void {
  root.innerHTML = `
    <div class="message-box ${isError ? 'error' : 'info'}" role="alert">
      <p>${escapeHtml(text)}</p>
      <button class="btn-retry" onclick="window.location.reload()" aria-label="Попробовать снова">
        Попробовать снова
      </button>
    </div>`;
}

// ---- views ----
async function showHome(): Promise<void> {
  teardownPlayer();
  setActiveNav(null);
  root.innerHTML = '<h1 id="page-title">Новые релизы</h1><div class="grid" id="grid" role="list"></div>';
  document.getElementById('grid')!.innerHTML = skeletonGrid(12);
  
  try {
    const data = await fetchJson<Release[]>('/api/updates?limit=30');
    const titleEl = document.getElementById('page-title');
    if (titleEl) {
      titleEl.innerHTML = `Новые релизы<span class="count">${data.length}</span>`;
    }
    renderGrid('grid', data);
  } catch (e) {
    const errorMsg = e instanceof ApiError ? e.userMessage : 'Не удалось загрузить обновления';
    showMessage(`${errorMsg}. Проверь подключение или API.`);
  }
}

async function showCatalog(type: CatalogType): Promise<void> {
  teardownPlayer();
  setActiveNav(type);
  root.innerHTML = `<h1 id="page-title">${CATALOG_LABELS[type]}</h1><div class="grid" id="grid" role="list"></div>`;
  document.getElementById('grid')!.innerHTML = skeletonGrid(12);
  
  try {
    const data = await fetchJson<Release[]>(`/api/catalog?type=${type}&limit=30`);
    const titleEl = document.getElementById('page-title');
    if (titleEl) {
      titleEl.innerHTML = `${CATALOG_LABELS[type]}<span class="count">${data.length}</span>`;
    }
    renderGrid('grid', data);
  } catch (e) {
    const errorMsg = e instanceof ApiError ? e.userMessage : 'Не удалось загрузить каталог';
    showMessage(errorMsg);
  }
}

async function openTitle(idOrAlias: number | string): Promise<void> {
  teardownPlayer();
  root.innerHTML = '<div class="page-loading" role="status" aria-live="polite"><div class="spinner"></div>Загрузка...</div>';
  
  try {
    const t = await fetchJson<ReleaseDetail>(`/api/title/${encodeURIComponent(idOrAlias)}`);
    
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
      ? `<div class="episode-list" role="list" aria-label="Список эпизодов">${t.episodes.map((ep) =>
          `<button class="episode-btn" data-ordinal="${ep.ordinal}" 
           role="listitem"
           title="${escapeHtml(ep.name || `Эпизод ${ep.ordinal}`)}"
           aria-label="Эпизод ${ep.ordinal}${ep.name ? ': ' + ep.name : ''}">` +
          `<span class="ep-num">${ep.ordinal}</span>` +
          (ep.name ? `<span class="ep-name">${escapeHtml(ep.name)}</span>` : '') +
          (ep.duration ? `<span class="ep-time">${formatTime(ep.duration)}</span>` : '') +
          `</button>`).join('')}</div>`
      : '<p>Эпизоды ещё не загружены.</p>';

    const titleText = escapeHtml(titleOf(t));
    
    root.innerHTML = `
      <div class="hero-backdrop" style="background-image: url('${posterUrl(t)}')" aria-hidden="true"></div>
      <button class="back-btn" data-back aria-label="Вернуться назад">
        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" aria-hidden="true">
          <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
        </svg>
        Назад
      </button>
      <div class="title-layout">
        <div class="poster-frame">
          <div class="poster-glow" aria-hidden="true"></div>
          <img class="title-poster" src="${posterUrl(t)}" alt="Постер аниме ${titleText}" />
        </div>
        <div class="title-info">
          <h1>${titleText}</h1>
          ${t.names.en ? `<p class="muted en">${escapeHtml(t.names.en)}</p>` : ''}
          ${chipsHtml ? `<div class="title-meta" role="list" aria-label="Информация о тайтле">${chipsHtml}</div>` : ''}
          ${t.genres.length ? `<div class="tags" role="list" aria-label="Жанры">${tags}</div>` : ''}
          <div class="desc" aria-label="Описание">${escapeHtml(t.description || 'Описание отсутствует.')}</div>
        </div>
      </div>
      <div class="sub-block">
        <h2>Эпизоды</h2>
        <span class="ep-count">${t.episodes.length} шт.</span>
      </div>
      ${episodeButtons}
      <div class="player-box" id="playerBox" hidden>
        <h2><span class="lbl">Плеер</span>: <em id="epLabel"></em></h2>
        ${playerHtml()}
      </div>
    `;
    
    renderQualityMenu();
    setupPlayerHandlers();
  } catch (e) {
    const errorMsg = e instanceof ApiError ? e.userMessage : 'Ошибка загрузки тайтла';
    showMessage(errorMsg);
  }
}

// ---- search ----
function showSearch(): void {
  teardownPlayer();
  setActiveNav(null);
  root.innerHTML = `
    <h1>Поиск</h1>
    <input type="text" id="searchInput2" placeholder="Найти аниме..." class="search-input" />
    <div class="grid" id="searchGrid" style="margin-top:1.5rem;"></div>
  `;
  const input = document.getElementById('searchInput2') as HTMLInputElement;
  input.value = localStorage.getItem(LS_SEARCH) || '';
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void doSearch(input.value);
  });
}

async function doSearch(query?: string): Promise<void> {
  teardownPlayer();
  const headerInput = document.getElementById('searchInput') as HTMLInputElement | null;
  const q = (query ?? headerInput?.value ?? '').trim();
  if (!q) return;
  saveSearch(q);

  root.innerHTML = `<h1>Результаты: ${escapeHtml(q)}</h1><div class="grid" id="searchGrid"></div>`;
  document.getElementById('searchGrid')!.innerHTML = skeletonGrid(8);
  try {
    const data = (await fetchJson(`/api/search?q=${encodeURIComponent(q)}&limit=30`)) as Release[];
    renderGrid('searchGrid', data);
  } catch (e) {
    document.getElementById('searchGrid')!.innerHTML = '<p style="color:#f66">Ошибка поиска.</p>';
  }
}

// ================= events =================
let currentEpisodes: Episode[] = [];

root.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;

  const card = target.closest<HTMLElement>('.card');
  if (card?.dataset.id) {
    void openTitle(Number(card.dataset.id));
    return;
  }

  if (target.closest('[data-back]')) {
    void showHome();
    return;
  }

  const btn = target.closest<HTMLElement>('.episode-btn');
  if (btn?.dataset.ordinal) {
    const ep = currentEpisodes.find((x) => x.ordinal === Number(btn.dataset.ordinal));
    if (ep) playEpisode(ep);
  }
});

root.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement;
  if ((e.key === 'Enter' || e.key === ' ') && target.classList.contains('card')) {
    e.preventDefault();
    target.click();
  }
});

// close open menus on outside click
document.addEventListener('click', (e) => {
  if (!(e.target as HTMLElement).closest('.menu-wrap')) {
    document.querySelectorAll<HTMLElement>('.menu.open').forEach((m) => m.classList.remove('open'));
  }
});

// header nav
document.querySelectorAll<HTMLElement>('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const page = btn.dataset.page as 'search' | undefined;
    if (page === 'search') {
      showSearch();
      return;
    }
    const type = btn.dataset.type as CatalogType | undefined;
    if (!type) void showHome();
    else void showCatalog(type);
  });
});

// header search
document.getElementById('searchInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void doSearch((e.target as HTMLInputElement).value);
});

// ---- restore persisted state (search + continue watching) ----
async function resumeWatch(watch: { id: number; ordinal: number; time: number }): Promise<void> {
  await openTitle(watch.id);
  const ep = currentEpisodes.find((x) => x.ordinal === watch.ordinal) ?? currentEpisodes[currentEpisodes.length - 1];
  if (!ep) return;
  playEpisode(ep);
  if (watch.time > 5) {
    const v = document.getElementById('videoEl') as HTMLVideoElement | null;
    if (v) {
      v.addEventListener('loadedmetadata', () => {
        v.currentTime = watch.time;
        lastSavedSec = Math.floor(watch.time);
      }, { once: true });
    }
  }
}

function restoreState(): void {
  const savedSearch = localStorage.getItem(LS_SEARCH);
  const hi = document.getElementById('searchInput') as HTMLInputElement | null;
  if (savedSearch && hi) hi.value = savedSearch;

  let watch: { id: number; ordinal: number; time: number } | null = null;
  try {
    const raw = JSON.parse(localStorage.getItem(LS_WATCH) || 'null');
    if (raw && typeof raw === 'object' && typeof raw.id === 'number') watch = raw as { id: number; ordinal: number; time: number };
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