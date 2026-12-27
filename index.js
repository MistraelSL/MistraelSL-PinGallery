/*
 * MistraelSL Pin Gallery · Copyright (c) 2026 MistraelSL
 * Проприетарная source-available лицензия: см. LICENSE.
 * Галерея сгенерированных картинок: персонажи — персональные доски,
 * внутри каждой — изображения из соответствующей папки.
 *
 * Используются только штатные запросы сервера таверны:
 *   POST /api/images/folders  — список папок в user/images
 *   POST /api/images/list     — файлы папки (отсортированы по дате)
 *   POST /api/images/delete   — удаление файла
 *   HEAD user/images/...      — вес и дата файла (Content-Length, Last-Modified)
 */

import {
    SORTS, formatBytes, formatDate, formatDateTime, formatCount, timestampFromName,
    imageKeyFromSrc, parseImageInstruction, filterEntries, sortEntries, paginate, effectiveColumns,
    buildEntries, findEntryForCharacter, masonryLayout, clampSettingsWidth, normalizeTrashEntries,
} from './src/utils.js';
import { AUTHOR, AUTHOR_SIGNATURE, authorshipIsIntact } from './src/authorship.js';
import { STORES, dbGet, dbPut, dbDelete, useCacheScope } from './src/db.js';
import { generatedMedia, labels, validPart } from './src/generation.js';
import { bindThumb, stopThumbs, releaseThumbs, setMetaListener, dropThumb, pruneThumbs, getFileMeta, invalidateFileCache } from './src/thumbs.js';

const NS = 'msl-pins';
const SETTINGS_KEY = 'mistraelslPinGallery';
const LS_FAB = `${NS}:fab`;
let LS_STAT;
function configureCache() {
    const s = settings();
    if (typeof s.cacheId !== 'string' || !/^[a-f0-9]{32}$/.test(s.cacheId)) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        s.cacheId = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        saveSettings();
    }
    useCacheScope(s.cacheId);
    LS_STAT = NS + ':stat:' + s.cacheId;
}
const STALE_MS = 60_000;
const PIN_CHUNK = 48;
const PANEL_SIZES = Object.freeze([70, 75, 80, 85, 90, 95, 98, 99, 100]);
const LEGACY_PANEL_SIZES = Object.freeze({ compact: 70, standard: 90, large: 98, full: 100 });
const VIEWER_SIZES = Object.freeze(['small', 'medium', 'large']);
const VIEWER_PRESET_SCALE = Object.freeze({ small: 40, medium: 60, large: 88 });
const PIN_SORTS = Object.freeze(SORTS.filter(x => !['many','few'].includes(x.id)));

const THEMES = Object.freeze([
    { id: 'graphite', name: 'Графит', sw: ['#3b3d42', '#a9aeb5'] },
    { id: 'light', name: 'Светлая', sw: ['#f3f5f7', '#2b9a8c'] },
    { id: 'rose', name: 'Розовая', sw: ['#fdeef2', '#e0527a'] },
    { id: 'mint', name: 'Мята', sw: ['#e8f5f2', '#1f9d8a'] },
    { id: 'lilac', name: 'Сирень', sw: ['#2c2438', '#a78bfa'] },
    { id: 'kitsune', name: 'Кицунэ', sw: ['#655c4e', '#a63c52', '#d8cbb8', '#37342f'] },
    { id: 'needle', name: 'Чернила', sw: ['#f2eee6', '#f36a21', '#171714', '#1c1b19'] },
    { id: 'cornflower', name: 'Василёк', sw: ['#d6e2eb', '#7d2838', '#779bb4', '#203c50'] },
    { id: 'poster', name: 'Афиша', sw: ['#201d1e', '#c43a43', '#f0e6d8', '#7e1d27'] },
    { id: 'froglight', name: 'Неон', sw: ['#426045', '#c0a0e8', '#a8d46f', '#3c2d50'] },
    { id: 'archive', name: 'Архив', sw: ['#38372a', '#d7c795', '#77745a', '#11120f'] },
    { id: 'retro', name: 'Ретро', sw: ['#f3ead0', '#e7b933', '#4ba5a8', '#4a3127'] },
    { id: 'starfield', name: 'Звёзды', sw: ['#30265b', '#aaa0f2', '#6fc3f0', '#322461'] },
    { id: 'sakura', name: 'Сакура', sw: ['#f8e8ed', '#b63e66', '#f1b8c8', '#672536'] },
    { id: 'abyss', name: 'Глубина', sw: ['#102a38', '#4fc4c8', '#7b9de8', '#071923'] },
    { id: 'caramel', name: 'Карамель', sw: ['#4a3428', '#c58a58', '#e2b866', '#261b16'] },
    { id: 'peony', name: 'Пион', sw: ['#3c1d38', '#e8899f', '#b79be0', '#711e50'] },
    { id: 'glacier', name: 'Лёд', sw: ['#e7edf2', '#416a8c', '#9db8ce', '#34495e'] },
    { id: 'amber', name: 'Янтарь', sw: ['#242424', '#f2c94c', '#b07a55', '#3b2b12'] },
]);

const DEFAULTS = Object.freeze({
    theme: 'graphite',
    accent: '',
    gradient: false,
    cols: 5,
    rows: 4,
    radius: 16,
    cover: 'collage',
    showName: true,
    showCount: true,
    showDate: true,
    showSize: true,
    fab: true,
    sort: 'new',
    panelSize: 90,
    viewerSize: 'medium',
    viewerScale: 60,
    autoOpen: true,
    pinSort: 'new',
    settingsWidth: 340,
    trash: [],
    favorites: [],
});

/* ============================================================
 * Иконки (простые контурные, 24×24)
 * ============================================================ */
const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    pencil: '<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/><path d="M14 7l3 3"/>',
    rescan: '<path d="M20 11a8 8 0 0 0-14-4.5L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14 4.5L20 15"/><path d="M20 20v-5h-5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    prev: '<path d="M15 5l-8 7 8 7z" fill="currentColor"/>',
    next: '<path d="M9 5l8 7-8 7z" fill="currentColor"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    select: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
    stack: '<rect x="7" y="3" width="14" height="13" rx="3"/><path d="M4 8v10a3 3 0 0 0 3 3h10"/><circle cx="12.5" cy="8" r="1.5"/><path d="M8 14l3.5-3.5 3 3 2-2 3 3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
    more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3z"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
};

function icon(name, size = 20) {
    const span = document.createElement('span');
    span.className = 'msl-ico';
    span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
    return span;
}

/* ============================================================
 * Мелкие помощники
 * ============================================================ */
const ctx = () => SillyTavern.getContext();

function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
        for (const [k, v] of Object.entries(props)) {
            if (v == null || v === false) continue;
            if (k === 'class') el.className = v;
            else if (k === 'dataset') Object.assign(el.dataset, v);

            else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
            else el.setAttribute(k, v === true ? '' : v);
        }
    }
    for (const kid of kids.flat()) {
        if (kid == null || kid === false) continue;
        el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
}

const clampInt = (v, min, max, fallback) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const urlOf = (folder, file) => `user/images/${encodeURIComponent(folder)}/${encodeURIComponent(file)}`;
const keyOf = (folder, file) => `${folder}/${file}`;

function toast(kind, text) {
    try { window.toastr?.[kind]?.(text, 'Pin Gallery'); } catch { /* без уведомлений тоже можно */ }
}

async function pool(items, limit, fn) {
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            await fn(items[i], i);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/* ============================================================
 * Настройки (хранятся на сервере вместе с остальными настройками таверны)
 * ============================================================ */
function settings() {
    const store = ctx().extensionSettings;
    let s = store[SETTINGS_KEY];
    if (!s || typeof s !== 'object') s = store[SETTINGS_KEY] = {};
    for (const [k, v] of Object.entries(DEFAULTS)) if (!(k in s)) s[k] = Array.isArray(v) ? [] : v;
    s.cols = clampInt(s.cols, 3, 6, DEFAULTS.cols);
    s.rows = clampInt(s.rows, 2, 4, DEFAULTS.rows);
    s.radius = clampInt(s.radius, 0, 28, DEFAULTS.radius);
    if (!THEMES.some((t) => t.id === s.theme)) s.theme = DEFAULTS.theme;
    if (!SORTS.some((x) => x.id === s.sort)) s.sort = DEFAULTS.sort;
    if (!['collage', 'pair', 'single'].includes(s.cover)) s.cover = DEFAULTS.cover;
    if (typeof s.panelSize === 'string') {
        s.panelSize = Object.hasOwn(LEGACY_PANEL_SIZES, s.panelSize) ? LEGACY_PANEL_SIZES[s.panelSize] : Number(s.panelSize);
    }
    if (!PANEL_SIZES.includes(s.panelSize)) s.panelSize = DEFAULTS.panelSize;
    if (![...VIEWER_SIZES, 'custom'].includes(s.viewerSize)) s.viewerSize = DEFAULTS.viewerSize;
    s.viewerScale = clampInt(s.viewerScale, 30, 100, DEFAULTS.viewerScale);
    if (!PIN_SORTS.some((x) => x.id === s.pinSort)) s.pinSort = DEFAULTS.pinSort;
    s.settingsWidth = clampInt(s.settingsWidth, 240, 760, DEFAULTS.settingsWidth);
    if (!Array.isArray(s.trash)) s.trash = [];
    if (!Array.isArray(s.favorites)) s.favorites = [];
    if (typeof s.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.accent)) s.accent = '';
    return s;
}
const saveSettings = () => ctx().saveSettingsDebounced?.();

let favoriteList, favoriteSet;
function isFavorite(folder, file) {
    const list = settings().favorites;
    if (favoriteList !== list || favoriteSet.size !== list.length) {
        favoriteList = list;
        favoriteSet = new Set(list);
    }
    return favoriteSet.has(keyOf(folder, file));
}

function toggleFavorite(folder, file) {
    const key = keyOf(folder, file);
    const s = settings();
    const favorites = new Set(s.favorites);
    if (favorites.has(key)) favorites.delete(key); else favorites.add(key);
    s.favorites = [...favorites];
    saveSettings();
    const item = UI.pinList?.querySelector(`.msl-item[data-file="${CSS.escape(file)}"]`);
    item?.classList.toggle('is-favorite', favorites.has(key));
    const deleteButton = item?.querySelector('.msl-del');
    if (deleteButton) {
        deleteButton.disabled = favorites.has(key);
        deleteButton.title = favorites.has(key) ? 'Избранное защищено от удаления' : 'В корзину';
    }
    updateLightboxActions();
    return favorites.has(key);
}

/* ============================================================
 * Состояние
 * ============================================================ */
const S = {
    built: false,
    open: false,
    trashOpen: false,
    view: 'grid', // 'grid' | 'pin'
    entries: [],
    allEntries: [],
    scanning: false,
    scanned: false,
    dirty: false,
    lastScan: 0,
    query: '',
    page: 1,
    current: null,
    selectMode: false,
    selected: new Set(),
    pinShown: 0,
    pinFiles: [],
    cards: new Map(),
    shownOrder: '',
    touched: new Set(),
    lb: null,
    confirmDone: null,
    autoOpenPending: false,
    promptIndex: new Map(),
    promptChatId: null,
    promptReady: false,
    promptTicket: 0,
    lbUiTimer: 0,
};
const UI = {};

/* ============================================================
 * Вес и дата файлов: HEAD-запросы с кэшем в localStorage
 * ============================================================ */
const stat = new Map(); // "папка/файл" -> { size, mtime }
const Q = { items: [], seen: new Set(), active: false };
let persistTimer = 0;
let statsLoaded = false;
const STAT_LIMIT = 4096;

function loadStatCache() {
    if (statsLoaded) return;
    statsLoaded = true;
    try {
        const raw = JSON.parse(localStorage.getItem(LS_STAT) || '{}');
        for (const [p, v] of Object.entries(raw)) {
            if (Array.isArray(v) && Number.isFinite(v[0])) stat.set(p, {
                size: v[0],
                mtime: Number.isFinite(v[1]) ? v[1] : null,
                width: Number.isFinite(v[2]) ? v[2] : null,
                height: Number.isFinite(v[3]) ? v[3] : null,
            });
        }
    } catch { /* кэш — просто ускорение */ }
}

function persistStats() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
        try {
            const out = {};
            // Bound synchronous serialization even after an explicit full size scan.
            let skip = Math.max(0, stat.size - STAT_LIMIT);
            for (const [p, v] of stat) {
                if (skip-- > 0) continue;
                if (v.size != null) out[p] = [v.size, v.mtime, v.width, v.height];
            }
            localStorage.setItem(LS_STAT, JSON.stringify(out));
        } catch { /* переполнение хранилища — не страшно */ }
    }, 1500);
}

async function headStat(folder, file) {
    // Общий с миниатюрами HEAD-кэш: одна проверка файла вместо двух параллельных запросов.
    return getFileMeta(folder, file);
}

function rememberDimensions(folder, file, width, height) {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    const key = keyOf(folder, file);
    const prev = stat.get(key) || { size: null, mtime: null };
    if (prev.width === width && prev.height === height) return;
    stat.set(key, { ...prev, width, height });
    persistStats();
}

function drainStatQueue() {
    Q.items.length = 0;
    Q.seen.clear();
}

const byWeight = mode => mode === 'heavy' || mode === 'light';

function requestSizes(entries) {
    for (const entry of entries) {
        for (const file of visibleFiles(entry)) enqueueStat(entry, file);
    }
    runStatQueue();
}

function enqueueStat(entry, file) {
    const key = keyOf(entry.folder, file);
    const cached = stat.get(key);
    if (cached?.size != null || Q.seen.has(key)) return;
    Q.seen.add(key);
    const item = { entry, file, key };
    Q.items.push(item);
}

async function runStatQueue() {
    if (Q.active || !Q.items.length || !S.open) return;
    Q.active = true;
    const worker = async () => {
        while (Q.items.length && S.open) {
            const it = Q.items.pop();
            const res = await headStat(it.entry.folder, it.file);
            if (!S.open || !Q.seen.has(it.key)) continue;
            stat.set(it.key, { ...stat.get(it.key), ...res });
            Q.seen.delete(it.key);
            S.touched.add(it.entry.key);
            scheduleMetaUpdate();
        }
    };
    try {
        await Promise.all([worker(), worker()]);
    } finally {
        Q.active = false;
        persistStats();
        if (Q.items.length && S.open) runStatQueue();
        else onStatsIdle();
    }
}

/* ---------- виртуальная корзина: скрытие без перемещения файла на диске ---------- */
function normalizedTrash() {
    return normalizeTrashEntries(settings().trash);
}

let trashList, trashPaths;
function trashSet() {
    const list = settings().trash;
    if (trashList !== list || trashPaths.size !== list.length) {
        trashList = list;
        trashPaths = new Set(normalizeTrashEntries(list).map(row => row.path));
    }
    return trashPaths;
}
function visibleFiles(entry) {
    const hidden = trashSet();
    return hidden.size ? entry.files.filter(file => !hidden.has(keyOf(entry.folder,file))) : entry.files.slice();
}

function trashRecords() {
    const source = S.allEntries.length ? S.allEntries : S.entries;
    const byFolder = new Map(source.map((entry) => [entry.folder, entry]));
    const files = new Map();
    return normalizedTrash().map((row) => {
        const cut = row.path.indexOf('/');
        const folder = row.path.slice(0, cut);
        const file = row.path.slice(cut + 1);
        const entry = byFolder.get(folder);
        if (!entry) return null;
        if (!files.has(entry)) files.set(entry, new Set(entry.files));
        if (!files.get(entry).has(file)) return null;
        return { ...row, key: row.path, folder, file, entry };
    }).filter(Boolean).sort((a, b) => b.date - a.date || a.file.localeCompare(b.file, 'ru', { numeric: true }));
}

function updateTrashButton() {
    if (!UI.trashBtn) return;
    const count = trashRecords().length;
    UI.trashCount.textContent = count > 99 ? '99+' : String(count);
    UI.trashCount.hidden = count === 0;
    UI.trashBtn.classList.toggle('has-items', count > 0);
    UI.trashBtn.title = count ? `Корзина · ${count}` : 'Корзина пуста';
}

function refreshTrashAffected(entries) {
    const affected = new Set(entries.filter(Boolean));
    for (const entry of affected) {
        recompute(entry);
        if (entry.orphan) {
            const index = S.entries.indexOf(entry);
            if (entry.count === 0 && index >= 0) S.entries.splice(index, 1);
            else if (entry.count > 0 && index < 0) S.entries.push(entry);
        }
        updateCardMeta(entry);
    }
    if (S.view === 'pin' && S.current) {
        renderPin();
        updateTitleMeta();
        updateSelbar();
    } else if (S.view === 'grid') renderGrid();
    updateSummary();
    updateTrashButton();
    if (S.trashOpen) renderTrash();
}

function trashFiles(entry, files) {
    const s = settings();
    s.trash = normalizedTrash();
    const existing = trashSet();
    const favorites = new Set(s.favorites);
    let added = 0;
    let protectedCount = 0;
    const now = Date.now();
    for (const file of files) {
        const key = keyOf(entry.folder, file);
        if (favorites.has(key)) { protectedCount++; continue; }
        if (existing.has(key)) continue;
        s.trash.push({ path: key, date: now });
        existing.add(key);
        S.selected.delete(file);
        added++;
    }
    if (added) {
        saveSettings();
        refreshTrashAffected([entry]);
        toast('success', added === 1 ? 'Перемещено в корзину' : `В корзине: ${added}`);
    }
    if (protectedCount) toast('info', `Избранное защищено: ${protectedCount}`);
    return { added, protectedCount };
}

function restoreTrash(records) {
    const keys = new Set(records.map((row) => row.key || row.path));
    if (!keys.size) return;
    const s = settings();
    s.trash = normalizedTrash().filter((row) => !keys.has(row.path));
    saveSettings();
    refreshTrashAffected(records.map((row) => row.entry));
    toast('success', keys.size === 1 ? 'Картинка восстановлена' : `Восстановлено: ${keys.size}`);
}

function cleanupTrash() {
    const valid = new Set();
    const source = S.allEntries.length ? S.allEntries : S.entries;
    for (const entry of source) for (const file of entry.files) valid.add(keyOf(entry.folder, file));
    const rows = normalizedTrash();
    const filtered = rows.filter((row) => valid.has(row.path));
    if (filtered.length !== rows.length) {
        settings().trash = filtered;
        saveSettings();
    }
}

function recompute(e) {
    let sum = 0;
    let known = 0;
    const hidden = trashSet();
    let newest, total = 0;
    for (const f of e.files) {
        if (hidden.has(keyOf(e.folder,f))) continue;
        newest ??= f;
        total++;
        const st = stat.get(keyOf(e.folder, f));
        if (st && st.size != null) { sum += st.size; known++; }
    }
    e.count = total;
    e.size = sum;
    e.known = known;
    e.sizeComplete = known === total;
    const st = newest ? stat.get(keyOf(e.folder, newest)) : null;
    e.lastTs = e.count ? (st?.mtime || timestampFromName(newest) || null) : null;
}

let metaTimer = 0;
function scheduleMetaUpdate() {
    if (metaTimer) return;
    metaTimer = setTimeout(() => {
        metaTimer = 0;
        for (const key of S.touched) {
            const e = S.entries.find((x) => x.key === key);
            if (!e) continue;
            recompute(e);
            updateCardMeta(e);
            if (S.view === 'pin' && S.current === e) updateTitleMeta();
        }
        S.touched.clear();
        updateSummary();
    }, 250);
}

function onStatsIdle() {
    if (!S.open || S.scanning) return;
    for (const e of S.entries) recompute(e);
    updateSummary();
    if (S.view === 'grid' && S.shownOrder !== currentOrderKey()) renderGrid();
    if (S.view === 'pin' && byWeight(settings().pinSort) && !S.lb) renderPin(false);
}

/* ============================================================
 * Работа с сервером
 * ============================================================ */
const reqHeaders = () => ctx().getRequestHeaders?.() ?? { 'Content-Type': 'application/json' };

async function api(url, body, signal) {
    const r = await fetch(url, { method: 'POST', mode: 'same-origin', redirect: 'error', headers: reqHeaders(), body: JSON.stringify(body), signal });
    if (!r.ok) {
        const err = new Error(`HTTP ${r.status} ${url}`);
        err.status = r.status;
        throw err;
    }
    return r;
}

/* ---------- промты из уже загруженного чата (локально, без сети) ---------- */
let promptScheduleTimer = 0;

function currentChatId(c = ctx()) {
    return String(c.getCurrentChatId?.() ?? c.chatId ?? '');
}

function addInstructionImages(images, target) {
    for (const img of images) {
        const key = imageKeyFromSrc(img.getAttribute('src'), document.baseURI, location.origin);
        if (!key) continue;
        const data = parseImageInstruction(img.getAttribute('data-iig-instruction'));
        mergeInstruction(target, key, data);
        mergeInstruction(target, key, labels({model:img.getAttribute('data-iig-model'),provider:img.getAttribute('data-iig-provider')}));
    }
}

function addMessageInstructions(message, target) {
    for (const item of generatedMedia(message)) {
        const key = imageKeyFromSrc(item.url, document.baseURI, location.origin);
        const prompt = item.source === 'generated' && typeof item.title === 'string' ? item.title.slice(0, 16384) : '';
        const info = labels(item);
        mergeInstruction(target, key, { prompt, ...info });

    }
    const texts = [message?.mes, message?.extra?.display_text];
    for (const text of new Set(texts.filter((x) => typeof x === 'string'))) {
        if (!text.includes('data-iig-') || text.length > 2000000) continue;
        const template = document.createElement('template');
        // template не подключается к документу: ни скрипты, ни загрузка картинок не выполняются.
        template.innerHTML = text;
        addInstructionImages(template.content.querySelectorAll('img[data-iig-instruction], img[data-iig-model], img[data-iig-provider]'), target);
    }
}

/* ---------- промты из всех чатов персонажа (читаем чаты на своём сервере таверны) ---------- */
S.promptStore = new Map();   // найденные промты только до закрытия панели
S.promptSearched = new Set(); // для каких персонажей уже искали в этом сеансе
S.promptSearchResults = new Map(); // entry.key -> { checked, failed, listFailed }
S.promptSearch = { running: false, done: 0, total: 0, key: '', controller: null, token: null };

// Only per-image names go into IndexedDB. Prompt text stays in memory.
const generationCache = new Map();
const promptFor = key => ({
    ...generationCache.get(key), ...S.promptStore.get(key), ...S.promptIndex.get(key),
    observed: Boolean(generationCache.get(key)?.observed && !S.promptStore.get(key)?.model && !S.promptIndex.get(key)?.model),
});

function mergeInstruction(target, key, data) {
    if (!key || !data) return;
    const merged = { ...target.get(key) };
    for (const field of ['model', 'provider', 'prompt', 'style', 'aspectRatio', 'imageSize']) {
        if (typeof data[field] === 'string' && data[field]) merged[field] = data[field];
    }
    if (Object.keys(merged).length) target.set(key, merged);
}

function rememberPrompts(map) {
    for (const [key, data] of map) mergeInstruction(S.promptStore, key, data);
}

async function loadGeneration(key) {
    if (generationCache.has(key)) return;
    const record = await dbGet(STORES.meta, key);
    if (generationCache.has(key)) return;
    generationCache.set(key, { ...labels(record), observed:record?.observed === true });
    if (S.lb && keyOf(S.lb.entry.folder, S.lb.files[S.lb.index]) === key) updateLightboxInfo();
}

// Native SillyTavern sends a newly generated standalone attachment with origin "extension".
// Never apply today's selector values to historical pictures or to text model fields.
function captureGeneration(index, origin) {
    if (origin !== 'extension' || !Number.isInteger(index)) return;
    const message = ctx().chat?.[index];
    const media = generatedMedia(message);
    for (const item of media) {
        const key = imageKeyFromSrc(item.url, document.baseURI, location.origin);
        if (!key) continue;
        const record = labels(item);
        // Only a new, unambiguous standalone generation may use the live selectors.
        if (media.length === 1 && item.source === 'generated' && item.generation_type != null && !record.model) {
            const selected = document.querySelector('select#sd_model');
            const source = document.querySelector('select#sd_source')?.value;
            const picked = labels({ model:selected?.value, model_name:selected?.selectedOptions?.[0]?.textContent, provider:source });
            if (picked.model && (!record.provider || record.provider === picked.provider)) {
                Object.assign(record,picked,{observed:true});
            } else if (!record.provider && picked.provider) {
                Object.assign(record,{provider:picked.provider,observed:true});
            }
        }
        if (record.model || record.provider) saveGeneration(key, record);
    }

}

function saveGeneration(key, record) {
    generationCache.set(key, record);
    dbPut(STORES.meta, key, record);
    S.dirty = true;
    updateLightboxInfo();
}

// Inline Image Generation replaces its loading node with one specific local image.
// Associate the selection with that node, not with the last open chat or a global timestamp.
function watchInlineGenerations() {
    const chat = document.getElementById('chat');
    if (!chat) return;
    const pending = new WeakMap();
    const sourceNames = new Map([
        ['openai', 'OpenAI-совместимый API'], ['gemini', 'Gemini-совместимый API'], ['naistera', 'Naistera'],
    ]);
    const observer = new MutationObserver(changes => {
        for (const change of changes) {
            if (change.addedNodes.length !== 1) continue;
            const node = change.addedNodes[0];
            if (node.nodeType !== 1) continue;
            const placeholders = node.classList.contains('iig-loading-placeholder')
                ? [node] : node.querySelectorAll('.iig-loading-placeholder');
            if (placeholders.length) {
                const type = document.querySelector('select#iig_api_type')?.value;
                if (!sourceNames.has(type)) continue;
                const selector = type === 'naistera' ? '#iig_naistera_model' : '#iig_model';
                const field = document.querySelector('select'+selector+',input[type="text"]'+selector);
                const record = labels({ model:field?.value, model_name:field?.selectedOptions?.[0]?.textContent,
                    provider:sourceNames.get(type) });
                for (const placeholder of placeholders) pending.set(placeholder,{...record,observed:true});
            } else if (change.removedNodes.length === 1) {
                const placeholder = change.removedNodes[0];
                const record = pending.get(placeholder);
                if (!record) continue;
                pending.delete(placeholder);
                const images = node.matches('img.iig-generated-image') ? [node] : node.querySelectorAll('img.iig-generated-image');
                if (images.length !== 1) continue;
                const key = imageKeyFromSrc(images[0].getAttribute('src'), document.baseURI, location.origin);
                if (key) saveGeneration(key, record);
            }
        }
    });
    observer.observe(chat, { childList:true, subtree:true });
}

function avatarsOf(entry) {
    const names = new Set([entry.name, ...(entry.alsoNamed || [])]);
    const list = (ctx().characters || []).filter((ch) => ch?.avatar && names.has(ch.name)).map((ch) => ch.avatar);
    if (entry.avatar) list.push(entry.avatar);
    return [...new Set(list)];
}

const canSearchPrompts = (entry) => !entry.orphan && avatarsOf(entry).length > 0;

function cancelPromptSearch() {
    if (S.promptSearch.running) S.promptSearch.controller?.abort();
}

async function searchPromptsInChats(entry) {
    const ps = S.promptSearch;
    if (ps.running) {
        if (ps.key !== entry.key) cancelPromptSearch();
        return;
    }
    S.promptSearchResults.delete(entry.key);
    const controller = new AbortController();
    const token = {};
    Object.assign(ps, { running: true, done: 0, total: 0, key: entry.key, controller, token });
    updateLightboxInfo();
    const found = new Map();
    let failed = 0;
    let listFailed = 0;
    try {
        const jobs = [];
        const seenJobs = new Set();
        for (const avatar of avatarsOf(entry)) {
            if (controller.signal.aborted) return;
            try {
                const list = await (await api('/api/characters/chats', { avatar_url: avatar, simple: true }, controller.signal)).json();
                if (Array.isArray(list)) for (const ch of list) {
                    const id = ch.file_id || String(ch.file_name || '').replace(/\.jsonl$/, '');
                    const unique = `${avatar}\0${id}`;
                    if (id && !seenJobs.has(unique)) {
                        seenJobs.add(unique);
                        jobs.push({ avatar, id });
                    }
                }
            } catch (err) {
                if (controller.signal.aborted) return;
                listFailed++;
            }
        }
        ps.total = jobs.length;
        updateLightboxInfo();
        await pool(jobs, 2, async (job) => {
            if (controller.signal.aborted) return;
            try {
                const messages = await (await api('/api/chats/get', { avatar_url: job.avatar, file_name: job.id }, controller.signal)).json();
                if (Array.isArray(messages)) {
                    for (let i = 0; i < messages.length; i++) {
                        if (controller.signal.aborted) return;
                        addMessageInstructions(messages[i], found);
                        if (i % 40 === 39) await new Promise((r) => setTimeout(r, 0));
                    }
                }
            } catch (err) {
                if (controller.signal.aborted) return;
                failed++;
            }
            if (controller.signal.aborted) return;
            ps.done++;
            updateLightboxInfo();
        });
        if (controller.signal.aborted) return;
        rememberPrompts(found);
        S.promptSearched.add(entry.key);
        S.promptSearchResults.set(entry.key, {
            checked: jobs.length - failed,
            failed,
            listFailed,
        });
    } finally {
        if (ps.token === token) {
            ps.running = false;
            ps.controller = null;
            ps.token = null;
            updateLightboxInfo();
        }
    }
}

function schedulePromptIndex() {
    const ticket = ++S.promptTicket;
    clearTimeout(promptScheduleTimer);
    S.promptReady = false;
    if (!S.open || !S.lb || UI.lbInfo.hidden) return;
    promptScheduleTimer = setTimeout(() => {
        if (ticket !== S.promptTicket || !S.open) return;
        const c = ctx();
        const chatId = currentChatId(c);
        const messages = Array.isArray(c.chat) ? c.chat.slice() : [];
        if (S.promptChatId !== chatId) S.promptIndex.clear();
        const next = new Map();
        let cursor = 0;
        const chunk = () => {
            if (ticket !== S.promptTicket || !S.open) return;
            const end = Math.min(messages.length, cursor + 24);
            for (; cursor < end; cursor++) addMessageInstructions(messages[cursor], next);
            if (cursor < messages.length) {
                setTimeout(chunk, 0);
                return;
            }
            // Генератор может заменить разметку только в живом DOM — учитываем и её.
            addInstructionImages(document.querySelectorAll('#chat img[data-iig-instruction]'), next);
            S.promptIndex = next;
            rememberPrompts(next);
            S.promptChatId = chatId;
            S.promptReady = true;
            updateLightboxInfo();
        };
        chunk();
    }, 60);
}

/* ---------- автопривязка к открытому чату ---------- */
function currentCharacter() {
    try {
        const c = ctx();
        if (c.groupId || c.selectedGroup || c.characterId == null) return null;
        return c.characters?.[c.characterId] || null;
    } catch {
        return null;
    }
}

function tryAutoOpenCurrent() {
    if (!S.autoOpenPending) return false;
    const character = currentCharacter();
    if (!character) {
        S.autoOpenPending = false;
        return false;
    }
    const c = ctx();
    const entry = findEntryForCharacter(S.entries, character, c.extensionSettings?.gallery?.folders);
    if (!entry) return false;
    S.autoOpenPending = false;
    if (S.view !== 'pin' || S.current?.key !== entry.key) openPin(entry.key);
    return true;
}

let scanController;
async function scan() {
    if (S.scanning) return;
    const controller = scanController = new AbortController();
    const { signal } = controller;
    ensureUI();
    S.scanning = true;
    setScanning(true);
    drainStatQueue();
    invalidateFileCache();
    const prev = new Map(S.entries.map((e) => [e.key, e]));
    try {
        const c = ctx();
        const folders = await (await api('/api/images/folders', {}, signal)).json();
        if (signal.aborted) return;
        if (!Array.isArray(folders)) throw new Error('Неожиданный ответ сервера');

        const base = buildEntries({
            characters: c.characters || [],
            folders: folders.filter(validPart),
            folderMap: c.extensionSettings?.gallery?.folders,
        });

        // Сначала показываем прошлый снимок, затем обновляем карточки по одной:
        // открытие больше не ждёт завершения запросов ко всем папкам.
        for (const e of base) {
            e.files = e.exists ? (prev.get(e.key)?.files ?? []) : [];
            recompute(e);
        }
        S.allEntries = base;
        S.entries = base.filter((e) => !e.orphan || e.count > 0);
        if (S.current) {
            const again = S.entries.find((x) => x.key === S.current.key);
            if (again) S.current = again; else backToGrid();
        }
        if (!tryAutoOpenCurrent()) {
            if (S.view === 'pin') { renderPin(); updateTitleMeta(); } else renderGrid();
        }

        // Несуществующие папки не запрашиваем: сервер иначе создаёт их на диске.
        const failed = [];
        const pending = base.filter(e => e.exists);
        const priority = new Set([S.current?.key, ...S.cards.keys()]);
        pending.sort((a, b) => Number(priority.has(b.key)) - Number(priority.has(a.key)));
        await pool(pending, 3, async (e) => {
            if (signal.aborted) return;
            try {
                const files = await (await api('/api/images/list', {
                    folder: e.folder, sortField: 'date', sortOrder: 'desc', type: 1,
                }, signal)).json();
                if (signal.aborted) return;
                if (!Array.isArray(files)) throw new Error('Invalid list');
                e.files = files.filter(validPart);
            } catch (err) {
                if (signal.aborted) return;
                e.files = prev.get(e.key)?.files ?? [];
                failed.push(e.folder);
            }
            recompute(e);
            if (S.open && byWeight(settings().sort)) requestSizes([e]);
            if (S.view === 'pin' && S.current?.key === e.key) {
                renderPin();
                updateTitleMeta();
            } else if (S.view === 'grid') {
                refreshCard(e);
            }
            if (S.open) scheduleSummary();
        });
        if (signal.aborted) return;

        S.entries = base.filter((e) => !(e.orphan && e.count === 0));
        S.lastScan = Date.now();
        S.scanned = true;
        S.dirty = false;

        if (failed.length) {
            toast('error', `Не удалось прочитать папок: ${failed.length}`);
        } else {
            const valid = new Set();
            for (const e of S.allEntries) for (const f of e.files) valid.add(keyOf(e.folder, f));
            for (const k of [...stat.keys()]) if (!valid.has(k)) stat.delete(k);
            pruneThumbs(valid);
            cleanupTrash();
        }

        if (S.current) {
            const again = S.entries.find((x) => x.key === S.current.key);
            if (again) S.current = again; else backToGrid();
        }
        tryAutoOpenCurrent();
        if (S.view === 'pin') updateTitleMeta(); else renderGrid();
        updateSummary();
        updateTrashButton();
        if (S.trashOpen) renderTrash();
        runStatQueue();
    } catch (err) {
        if (signal.aborted) return;
        toast('error', 'Не удалось получить список картинок');
        if (S.view === 'pin') renderPin(); else renderGrid();
    } finally {
        if (controller !== scanController) return;
        scanController = null;
        S.scanning = false;
        setScanning(false);
        updateSummary();
        if (S.open && S.view === 'pin' && S.current && !S.current.files.length) renderPin();
        else if (S.open && S.view === 'pin' && byWeight(settings().pinSort) && !Q.active && !S.lb) renderPin(false);
        else if (S.open && S.view === 'grid' && !S.entries.length && !S.scanned) renderGrid();
    }
}

async function deleteOne(folder, file) {
    try {
        if (!validPart(folder) || !validPart(file)) return 'fail';
        await api('/api/images/delete', { path: `user/images/${folder}/${file}` });
        dropThumb(folder, file);
        const key = keyOf(folder, file);
        S.promptStore.delete(key);
        S.promptIndex.delete(key);
        generationCache.delete(key);
        dbDelete(STORES.meta, key);
        return 'ok';
    } catch (err) {
        return err.status === 404 ? 'gone' : 'fail';
    }
}

async function purgeRecords(records) {
    const unique = new Map();
    const available = new Map();
    for (const row of records) {
        if (!row?.entry || !S.allEntries.includes(row.entry)) continue;
        if (!available.has(row.entry)) available.set(row.entry, new Set(row.entry.files));
        if (available.get(row.entry).has(row.file) && row.key === keyOf(row.entry.folder, row.file)) unique.set(row.key, row);
    }
    const favorites = new Set(settings().favorites);
    const candidates = [];
    let protectedCount = 0;
    for (const row of unique.values()) {
        if (favorites.has(row.key)) protectedCount++;
        else candidates.push(row);
    }
    let ok = 0;
    let fail = 0;
    const removedKeys = [];
    const affected = new Set();
    await pool(candidates, 4, async (row) => {
        if (isFavorite(row.entry.folder, row.file)) { protectedCount++; return; }
        const res = await deleteOne(row.entry.folder, row.file);
        if (res === 'fail') { fail++; return; }
        ok++;

        removedKeys.push(row.key);
        affected.add(row.entry);
        stat.delete(row.key);
        if (row.entry === S.current) S.selected.delete(row.file);
    });
    if (removedKeys.length) {
        const s = settings();
        const removed = new Set(removedKeys);
        for (const entry of affected) entry.files = entry.files.filter(file => !removed.has(keyOf(entry.folder, file)));
        const favoriteCount = s.favorites.length;
        const trashCount = normalizedTrash().length;
        s.favorites = s.favorites.filter((key) => !removed.has(key));
        s.trash = normalizedTrash().filter((row) => !removed.has(row.path));
        if (s.favorites.length !== favoriteCount || s.trash.length !== trashCount) saveSettings();
    }
    persistStats();
    refreshTrashAffected([...affected]);
    if (ok) toast('success', ok === 1 ? 'Удалено навсегда' : `Удалено навсегда: ${ok}`);
    if (fail) toast('error', `Не удалось удалить: ${fail}`);
    if (protectedCount) toast('info', `Избранное защищено: ${protectedCount}`);
    return { ok, fail, protectedCount };
}

function deleteFiles(entry, files) {
    return purgeRecords(files.map((file) => ({ entry, file, key: keyOf(entry.folder, file) })));
}

/* ============================================================
 * Оформление
 * ============================================================ */
function inkFor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum > 0.62 ? '#14161a' : '#ffffff';
}

function applySettingsWidth() {
    if (!UI.root) return;
    const width = clampSettingsWidth(settings().settingsWidth, window.innerWidth);
    UI.root.style.setProperty('--settings-width', `${width}px`);
    UI.settingsResize?.setAttribute('aria-valuenow', String(width));
}

function setSettingsWidth(value, persist = true) {
    settings().settingsWidth = clampSettingsWidth(value, window.innerWidth);
    applySettingsWidth();
    if (persist) saveSettings();
}

function bindSettingsResize() {
    const handle = UI.settingsResize;
    if (!handle) return;
    let drag = null;
    const finish = (ev) => {
        if (!drag || (ev.pointerId !== undefined && ev.pointerId !== drag.id)) return;
        drag = null;
        UI.root.classList.remove('is-resizing-settings');
        handle.classList.remove('is-dragging');
        if (handle.hasPointerCapture?.(ev.pointerId)) handle.releasePointerCapture(ev.pointerId);
        saveSettings();
    };
    handle.addEventListener('pointerdown', (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        ev.preventDefault();
        drag = { id: ev.pointerId, x: ev.clientX, width: UI.settings.getBoundingClientRect().width };
        handle.setPointerCapture?.(ev.pointerId);
        handle.classList.add('is-dragging');
        UI.root.classList.add('is-resizing-settings');
    });
    handle.addEventListener('pointermove', (ev) => {
        if (!drag || ev.pointerId !== drag.id) return;
        ev.preventDefault();
        setSettingsWidth(drag.width + drag.x - ev.clientX, false);
    });
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('dblclick', () => setSettingsWidth(DEFAULTS.settingsWidth));
    handle.addEventListener('keydown', (ev) => {
        const current = clampSettingsWidth(settings().settingsWidth, window.innerWidth);
        const step = ev.shiftKey ? 32 : 16;
        if (ev.key === 'ArrowLeft') setSettingsWidth(current + step);
        else if (ev.key === 'ArrowRight') setSettingsWidth(current - step);
        else if (ev.key === 'Home') setSettingsWidth(0);
        else if (ev.key === 'End') setSettingsWidth(10000);
        else return;
        ev.preventDefault();
        ev.stopPropagation();
    });
}

function applyAppearance() {
    if (!UI.root) return;
    const s = settings();
    const root = UI.root;
    root.dataset.theme = s.theme;
    root.dataset.panelSize = s.panelSize;
    root.style.setProperty('--panel-size', `${s.panelSize}%`);
    root.classList.toggle('has-gradient', !!s.gradient);
    if (UI.lb) UI.lb.dataset.size = s.viewerSize;
    if (s.accent) {
        root.style.setProperty('--accent', s.accent);
        root.style.setProperty('--accent-ink', inkFor(s.accent));
    } else {
        root.style.removeProperty('--accent');
        root.style.removeProperty('--accent-ink');
    }
    root.style.setProperty('--rows', String(s.rows));
    root.style.setProperty('--radius', `${s.radius}px`);
    root.style.setProperty('--cols-eff', String(effectiveColumns(s.cols, panelWidth())));
    root.classList.toggle('hide-name', !s.showName);
    root.classList.toggle('hide-count', !s.showCount);
    root.classList.toggle('hide-date', !s.showDate);
    root.classList.toggle('hide-size', !s.showSize);
    root.classList.toggle('hide-sub', !s.showDate && !s.showSize);
    root.classList.toggle('hide-info', !s.showName && !s.showCount && !s.showDate && !s.showSize);
    if (UI.fab) UI.fab.hidden = !s.fab;
    if (UI.fabToggle) UI.fabToggle.checked = !!s.fab;
    syncViewerSizeButtons();
    syncSortMenus();
    applySettingsWidth();
    if (S.view === 'pin') scheduleMasonryLayout();
}

/* ============================================================
 * Подписи карточек и общая сводка
 * ============================================================ */
let summaryFrame = 0;
function scheduleSummary() {
    if (!summaryFrame) summaryFrame = requestAnimationFrame(() => {
        summaryFrame = 0;
        if (S.open) updateSummary();
    });
}

function updateSummary() {
    if (!UI.summaryText) return;
    const withImages = S.entries.filter((e) => e.count > 0);
    const totalCount = withImages.reduce((sum, e) => sum + e.count, 0);
    const totalSize = withImages.reduce((sum, e) => sum + (e.size || 0), 0);
    const complete = withImages.every((e) => e.sizeComplete);
    const weight = complete ? formatBytes(totalSize) : Q.active ? 'Считаю вес…' : 'Узнать вес';
    UI.summaryStats.disabled = complete || Q.active || S.scanning;
    const latest = withImages.reduce((best, e) => (!best || (e.lastTs || 0) > (best.lastTs || 0) ? e : best), null);
    UI.summaryText.textContent = latest
        ? `Последняя генерация — ${latest.name}, ${latest.lastTs ? formatDateTime(latest.lastTs) : 'время уточняется'}`
        : 'Сгенерированных изображений пока нет';
    UI.summaryStats.textContent = withImages.length
        ? `${totalCount} фото · ${withImages.length} папок · ${weight}`
        : '0 фото · 0 папок';
    UI.summaryButton.disabled = !latest;
    UI.summaryButton.dataset.key = latest?.key || '';
}

const dateText = (e) => (e.count ? (e.lastTs ? formatDate(e.lastTs) : '…') : '—');
const sizeText = (e) => {
    if (!e.count) return '—';
    if (e.sizeComplete) return formatBytes(e.size);
    return e.known ? `${formatBytes(e.size)}…` : '…';
};

function updateCardMeta(e) {
    const el = S.cards.get(e.key);
    if (!el) return;
    el._r.count.textContent = formatCount(e.count);
    el._r.date.textContent = dateText(e);
    el._r.size.textContent = sizeText(e);
}

/* ============================================================
 * Сетка персонажей
 * ============================================================ */
function panelWidth() {
    return UI.panel?.clientWidth || window.innerWidth;
}

function perPage() {
    const s = settings();
    return effectiveColumns(s.cols, panelWidth()) * s.rows;
}

function visibleList() {
    return sortEntries(filterEntries(S.entries, S.query), settings().sort);
}

function currentOrderKey() {
    const list = visibleList();
    const pg = paginate(list.length, perPage(), S.page);
    return list.slice(pg.start, pg.end).map((e) => e.key).join('|');
}

function coverEl(e) {
    const wrap = h('div', { class: `msl-cover${e.count ? '' : ' is-empty'}` });
    if (!e.count) {
        wrap.append(icon('image', 34));
        return wrap;
    }
    const cover = settings().cover;
    const limit = cover === 'collage' ? 3 : cover === 'pair' ? 2 : 1;
    const hidden = trashSet();
    const files = [];
    for (const file of e.files) {
        if (!hidden.has(keyOf(e.folder, file))) files.push(file);
        if (files.length === limit) break;
    }
    wrap.classList.add(`n${files.length}`);
    for (const f of files) {
        const img = h('img', { alt: '', decoding: 'async', draggable: 'false' });
        img.addEventListener('error', () => img.classList.add('is-broken'));
        bindThumb(img, e.folder, f);
        wrap.append(img);
    }
    return wrap;
}

function cardEl(e) {
    const r = {
        count: h('span', { class: 'msl-count' }, formatCount(e.count)),
        date: h('span', { class: 'msl-date' }, dateText(e)),
        size: h('span', { class: 'msl-size' }, sizeText(e)),
    };
    const el = h('div', {
        class: `msl-pin${e.orphan ? ' is-orphan' : ''}`,
        role: 'button',
        tabindex: '0',
        title: e.orphan ? `Папка без персонажа: ${e.folder}` : e.name,
        dataset: { key: e.key },
        onclick: () => openPin(e.key),
        onkeydown: (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openPin(e.key); }
        },
    },
    coverEl(e),
    h('div', { class: 'msl-info' },
        h('div', { class: 'msl-row' }, h('span', { class: 'msl-name' }, e.name), r.count),
        h('div', { class: 'msl-row msl-sub' }, r.date, r.size)));
    el._r = r;
    return el;
}

function refreshCard(e) {
    const previous = S.cards.get(e.key);
    if (!previous?.isConnected) return;
    const fresh = cardEl(e);
    previous.replaceWith(fresh);
    S.cards.set(e.key, fresh);
}

function renderGrid() {
    if (!UI.grid) return;
    const s = settings();
    UI.root.style.setProperty('--cols-eff', String(effectiveColumns(s.cols, panelWidth())));
    const list = visibleList();
    const pg = paginate(list.length, perPage(), S.page);
    S.page = pg.page;

    S.cards.clear();
    const cards = list.slice(pg.start, pg.end).map((e) => {
        const el = cardEl(e);
        S.cards.set(e.key, el);
        return el;
    });
    releaseThumbs(UI.grid);
    UI.grid.replaceChildren(...cards);
    S.shownOrder = list.slice(pg.start, pg.end).map((e) => e.key).join('|');

    UI.pageNum.textContent = `${pg.page} / ${pg.pages}`;
    UI.prevPage.disabled = pg.page <= 1;
    UI.nextPage.disabled = pg.page >= pg.pages;

    let msg = '';
    if (!list.length) {
        if (S.scanning && !S.scanned) msg = 'Сканирую папки…';
        else if (S.query) msg = 'Никого не нашла по этому запросу';
        else msg = 'Пока нет ни персонажей, ни картинок';
    }
    UI.empty.textContent = msg;
    UI.empty.hidden = !msg;
    updateSummary();
}

/* ============================================================
 * Внутри пина: все картинки персонажа
 * ============================================================ */
function updateTitleMeta() {
    const e = S.current;
    if (!e) return;
    UI.titleName.textContent = e.name;
    UI.titleMeta.textContent = `${formatCount(e.count)} · ${sizeText(e)}`;
}

function capText(e, f) {
    const st = stat.get(keyOf(e.folder, f));
    const when = st?.mtime ?? timestampFromName(f);
    return `${formatDateTime(when)} · ${st?.size != null ? formatBytes(st.size) : '…'}`;
}

function pinItem(e, f, index) {
    const img = h('img', { alt: '', decoding: 'async', draggable: 'false' });
    const cap = h('span', { class: 'msl-cap' }, capText(e, f));
    const favorite = isFavorite(e.folder, f);
    const item = h('div', {
        class: `msl-item${S.selected.has(f) ? ' is-selected' : ''}${favorite ? ' is-favorite' : ''}`,
        tabindex: '0',
        dataset: { file: f },
        onclick: () => onItemClick(e, f, index),
        onkeydown: (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onItemClick(e, f, index); }
        },
        onpointerenter: () => { cap.textContent = capText(e, f); },
    },
    img,
    h('span', { class: 'msl-chk' }, icon('check', 14)),
    h('span', { class: 'msl-fav-mark', title: 'В избранном' }, icon('star', 14)),
    h('button', {
        class: 'msl-ib msl-del', type: 'button', disabled: favorite,
        title: favorite ? 'Избранное защищено от удаления' : 'В корзину',
        onclick: (ev) => { ev.stopPropagation(); trashFiles(e, [f]); },
    }, icon('trash', 16)),
    cap);
    img.addEventListener('load', () => {
        if (!img.naturalWidth || !img.naturalHeight || !item.isConnected) return;
        const ratio = img.naturalHeight / img.naturalWidth;
        if (Math.abs(Number(item.dataset.ratio || .75) - ratio) < .002) return;
        item.dataset.ratio = String(ratio);
        scheduleMasonryLayout();
    });
    img.addEventListener('error', () => {
        img.classList.add('is-broken');
        scheduleMasonryLayout();
    });
    // пропорции уже известны по прошлым открытиям — доска не прыгает, пока картинки догружаются
    const known = stat.get(keyOf(e.folder, f));
    if (known?.width && known?.height) item.dataset.ratio = String(known.height / known.width);
    bindThumb(img, e.folder, f);
    return item;
}

let pinObserver = null;
let masonryFrame = 0;

function scheduleMasonryLayout() {
    if (masonryFrame) return;
    masonryFrame = requestAnimationFrame(() => {
        masonryFrame = 0;
        layoutMasonry();
    });
}

function layoutMasonry() {
    if (!UI.pinList || S.view !== 'pin' || UI.pinList.hidden) return;
    const items = [...UI.pinList.children];
    const width = UI.pinList.clientWidth;
    if (!width) return;
    if (!items.length) { UI.pinList.style.height = '0px'; return; }

    const gap = 12;
    const desired = parseInt(getComputedStyle(UI.root).getPropertyValue('--pin-cols'), 10) || 3;
    const fitting = Math.max(1, Math.floor((width + gap) / 160));
    const columns = Math.max(1, Math.min(desired, fitting));
    const columnWidth = (width - gap * (columns - 1)) / columns;
    const heights = items.map((item) => {
        let ratio = Number(item.dataset.ratio);
        if (!Number.isFinite(ratio) || ratio <= 0) ratio = .75;
        return Math.max(90, Math.round(columnWidth * ratio));
    });
    const layout = masonryLayout(heights, { columns, columnWidth, gap });
    UI.pinList.style.height = `${layout.height}px`;
    UI.pinList.dataset.columns = String(columns);
    items.forEach((item, index) => {
        const position = layout.positions[index];
        const geometry = [columnWidth,position.x,position.y,position.height].join('/');
        if (item._geometry === geometry) return;
        item._geometry = geometry;
        item.style.width = `${columnWidth}px`;
        item.style.height = `${position.height}px`;
        item.style.transform = `translate(${position.x}px, ${position.y}px)`;
    });
}

function orderedPinFiles(entry) {
    const mode = settings().pinSort;
    // The server already returns newest first. Keep this order for equal sizes.
    const files = visibleFiles(entry);
    if (mode === 'az' || mode === 'za') {
        const collator = new Intl.Collator('ru', { numeric:true, sensitivity:'base' });
        files.sort((a,b) => collator.compare(a,b) * (mode === 'az' ? 1 : -1));
    } else if (byWeight(mode)) {
        const size = file => stat.get(keyOf(entry.folder,file))?.size;
        files.sort((a,b) => {
            const x = size(a), y = size(b);
            if (x == null || y == null) return Number(x == null) - Number(y == null);
            return mode === 'heavy' ? y - x : x - y;
        });
    } else if (mode === 'old') files.reverse();
    return files;
}

function renderPin(fetchSizes = true) {
    const e = S.current;
    if (!e || !UI.pin) return;
    pinObserver?.disconnect();
    if (fetchSizes && byWeight(settings().pinSort)) requestSizes([e]);
    S.pinFiles = orderedPinFiles(e);
    if (!S.pinFiles.length) {
        UI.pinEmpty.textContent = S.scanning
            ? 'Сканирую папку персонажа…'
            : 'В этой папке пока пусто. Здесь появятся картинки, которые вы сгенерируете в чатах с этим персонажем.';
        UI.pinEmpty.hidden = false;
        UI.pinList.hidden = true;
        UI.pinList.style.height = '0px';
        UI.pinMore.hidden = true;
        S.pinShown = 0;
        return;
    }
    UI.pinEmpty.hidden = true;
    UI.pinList.hidden = false;
    releaseThumbs(UI.pinList);
    UI.pinList.replaceChildren();
    S.pinShown = 0;
    appendPinChunk();
}

function appendPinChunk() {
    const e = S.current;
    if (!e) return;
    const next = Math.min(S.pinFiles.length, S.pinShown + PIN_CHUNK);
    const frag = document.createDocumentFragment();
    for (let i = S.pinShown; i < next; i++) frag.append(pinItem(e, S.pinFiles[i], i));
    S.pinShown = next;
    UI.pinList.append(frag);
    layoutMasonry();

    UI.pinMore.hidden = S.pinShown >= S.pinFiles.length;
    pinObserver?.disconnect();
    if (!UI.pinMore.hidden && 'IntersectionObserver' in window) {
        pinObserver = new IntersectionObserver((entries) => {
            if (entries.some((x) => x.isIntersecting)) appendPinChunk();
        }, { root: UI.body, rootMargin: '600px' });
        pinObserver.observe(UI.pinMore);
    }
}

function onItemClick(e, f, index) {
    if (S.selectMode) toggleSelect(f);
    else openLightbox(index);
}

function toggleSelect(f) {
    if (S.selected.has(f)) S.selected.delete(f); else S.selected.add(f);
    const el = UI.pinList.querySelector(`.msl-item[data-file="${CSS.escape(f)}"]`);
    el?.classList.toggle('is-selected', S.selected.has(f));
    updateSelbar();
}

function setSelectMode(on) {
    S.selectMode = on;
    if (!on) {
        S.selected.clear();
        UI.pinList.querySelectorAll('.msl-item.is-selected').forEach((el) => el.classList.remove('is-selected'));
    }
    UI.root.classList.toggle('is-selecting', on);
    UI.selToggle.classList.toggle('is-on', on);
    updateSelbar();
}

function updateSelbar() {
    const on = S.view === 'pin' && S.selectMode;
    UI.selbar.hidden = !on;
    UI.pager.hidden = S.view !== 'grid';
    UI.foot.hidden = S.view === 'pin' && !S.selectMode;
    UI.selCount.textContent = `Выбрано: ${S.selected.size}`;
    UI.selTrash.disabled = S.selected.size === 0;
    UI.selDelete.disabled = S.selected.size === 0;
}

async function askDelete(entry, files) {
    const many = files.length > 1;
    const ok = await confirmDialog(
        many ? `Удалить выбранные картинки (${files.length}) с диска? Это нельзя отменить.` : 'Удалить эту картинку с диска? Это нельзя отменить.',
        'Удалить навсегда');
    if (!ok) return false;
    await deleteFiles(entry, files);
    if (S.selectMode && !S.selected.size) updateSelbar();
    return true;
}

async function purgeTrashRecords(records) {
    if (!records.length) return false;
    const ok = await confirmDialog(
        records.length === 1
            ? 'Окончательно удалить эту картинку с диска? Восстановить её будет нельзя.'
            : `Окончательно удалить файлы из корзины (${records.length}) с диска? Это нельзя отменить.`,
        'Удалить навсегда');
    if (!ok) return false;
    await purgeRecords(records);
    return true;
}

function trashSelected() {
    if (S.current && S.selected.size) trashFiles(S.current, [...S.selected]);
}

/* ---------- открыть / закрыть пин ---------- */
/* Выпадающие списки в стиле панели, без нативного popup таверны. */
function closeSortMenus(except = null) {
    let closed = false;
    for (const dropdown of [UI.sort, UI.pinSort]) {
        if (dropdown && dropdown !== except && dropdown._menu && !dropdown._menu.hidden) {
            dropdown._close();
            closed = true;
        }
    }
    return closed;
}

function makeSortDropdown(options, initial, onChange, ariaLabel, className) {
    let value = options.some((x) => x.id === initial) ? initial : options[0].id;
    const label = h('span', { class: 'msl-sort-label' });
    const menu = h('div', { class: 'msl-dropdown-menu', role: 'listbox', hidden: true });
    const button = h('button', {
        class: 'msl-sort', type: 'button', 'aria-label': ariaLabel,
        'aria-haspopup': 'listbox', 'aria-expanded': 'false',
    }, label);
    const root = h('div', { class: `msl-dropdown ${className}` }, button, menu);
    const close = () => { menu.hidden = true; button.setAttribute('aria-expanded', 'false'); };
    const update = () => {
        label.textContent = options.find((x) => x.id === value)?.label || options[0].label;
        menu.querySelectorAll('.msl-dropdown-option').forEach((option) => {
            const selected = option.dataset.value === value;
            option.classList.toggle('is-on', selected);
            option.setAttribute('aria-selected', String(selected));
        });
    };
    root._menu = menu;
    root._close = close;
    root.setValue = (next) => { value = next; update(); };
    for (const option of options) {
        menu.append(h('button', {
            type: 'button', class: 'msl-dropdown-option', role: 'option',
            dataset: { value: option.id },
            onclick: (ev) => {
                ev.stopPropagation();
                value = option.id;
                update();
                onChange(value);
                close();
                button.focus({ preventScroll: true });
            },
        }, option.label));
    }
    button.addEventListener('click', () => {
        const opening = menu.hidden;
        closeSortMenus(root);
        menu.hidden = !opening;
        button.setAttribute('aria-expanded', String(opening));
    });
    button.addEventListener('keydown', (ev) => {
        if (ev.key !== 'ArrowDown') return;
        ev.preventDefault();
        closeSortMenus(root);
        menu.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        (menu.querySelector('.is-on') || menu.firstElementChild)?.focus();
    });
    menu.addEventListener('keydown', (ev) => {
        const items = [...menu.querySelectorAll('button')];
        const index = items.indexOf(menu.getRootNode().activeElement);
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
            ev.preventDefault();
            items[(index + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
        } else if (ev.key === 'Home') { ev.preventDefault(); items[0]?.focus(); }
        else if (ev.key === 'End') { ev.preventDefault(); items.at(-1)?.focus(); }
    });
    update();
    return root;
}

function syncSortMenus() {
    const s = settings();
    UI.sort?.setValue(s.sort);
    UI.pinSort?.setValue(s.pinSort);
}

function applyView() {
    closeSortMenus();
    const pin = S.view === 'pin';
    UI.root.dataset.view = S.view;
    UI.summary.hidden = pin;
    UI.toolbar.hidden = pin;
    UI.searchBox.hidden = pin;
    UI.sort.hidden = pin;
    UI.pinSort.hidden = !pin;
    UI.back.hidden = !pin;
    UI.title.hidden = !pin;
    UI.selToggle.hidden = !pin;
    UI.grid.hidden = pin;
    UI.pin.hidden = !pin;
    if (pin) UI.empty.hidden = true;
    updateSelbar();
}

function renderTrash() {
    if (!UI.trashGrid) return;
    const records = trashRecords();
    UI.trashGrid.replaceChildren();
    UI.trashGrid.hidden = records.length === 0;
    UI.trashEmpty.hidden = records.length > 0;
    UI.trashFoot.hidden = records.length === 0;
    let size = 0;
    let known = 0;
    for (const row of records) {
        const cached = stat.get(row.key);
        if (cached?.size != null) { size += cached.size; known++; }
        const restore = h('button', {
            type: 'button', class: 'msl-btn msl-trash-restore',
            onclick: () => restoreTrash([row]),
        }, 'Восстановить');
        const purge = h('button', {
            type: 'button', class: 'msl-btn msl-trash-purge', title: 'Удалить навсегда',
            onclick: () => purgeTrashRecords([row]),
        }, icon('trash', 15), 'Навсегда');
        UI.trashGrid.append(h('article', { class: 'msl-trash-card' },
            h('div', { class: 'msl-trash-image' },
                h('img', { src: urlOf(row.folder, row.file), alt: row.file, loading: 'lazy', decoding: 'async' }),
                h('span', { class: 'msl-trash-folder' }, row.entry.name)),
            h('div', { class: 'msl-trash-info' },
                h('div', { class: 'msl-trash-name', title: row.file }, row.file),
                h('div', { class: 'msl-trash-meta' }, `В корзине: ${formatDateTime(row.date)}`),
                h('div', { class: 'msl-trash-meta' }, cached?.size != null ? formatBytes(cached.size) : 'Вес уточняется'),
                h('div', { class: 'msl-trash-actions' }, restore, purge))));
    }
    UI.trashSummary.textContent = records.length
        ? `${records.length} фото · ${formatBytes(size)}${known < records.length ? '…' : ''}`
        : '0 фото';
    UI.trashRestoreAll.disabled = records.length === 0;
    UI.trashPurgeAll.disabled = records.length === 0;
    updateTrashButton();
}

function openTrash() {
    closeSettings();
    closeSortMenus();
    if (S.lb) closeLightbox();
    S.trashOpen = true;
    UI.trashView.hidden = false;
    renderTrash();
    UI.trashClose.focus({ preventScroll: true });
}

function closeTrash(restoreFocus = false) {
    S.trashOpen = false;
    if (UI.trashView) UI.trashView.hidden = true;
    if (restoreFocus) UI.trashBtn?.focus({ preventScroll: true });
}

function openPin(key) {
    const e = S.entries.find((x) => x.key === key);
    if (!e) return;
    closeTrash();
    S.autoOpenPending = false;
    closeSettings();
    S.view = 'pin';
    S.current = e;
    S.selectMode = false;
    S.selected.clear();
    UI.root.classList.remove('is-selecting');
    UI.selToggle.classList.remove('is-on');
    UI.titleAvatar.hidden = true;
    if (e.avatar) {
        UI.titleAvatar.onload = () => { UI.titleAvatar.hidden = false; };
        UI.titleAvatar.onerror = () => { UI.titleAvatar.hidden = true; };
        UI.titleAvatar.src = `/thumbnail?type=avatar&file=${encodeURIComponent(e.avatar)}`;
    }
    applyView();
    updateTitleMeta();
    renderPin();
    UI.body.scrollTop = 0;
}

function backToGrid() {
    closeTrash();
    S.autoOpenPending = false;
    S.view = 'grid';
    S.current = null;
    pinObserver?.disconnect();
    applyView();
    renderGrid();
}

/* ============================================================
 * Просмотр картинки
 * ============================================================ */
let lbLoadToken = 0;
let lbPreloadTimer = 0;
let lbStageFrame = 0;

function showLightboxChrome() {
    if (!UI.lb || UI.lb.hidden) return;
    UI.lb.classList.add('is-ui-visible');
    clearTimeout(S.lbUiTimer);
    if (!UI.lbInfo.hidden || !UI.lbMenu.hidden) return;
    S.lbUiTimer = setTimeout(() => UI.lb.classList.remove('is-ui-visible'), 2600);
}

function closeLightboxMenu() {
    if (!UI.lbMenu) return;
    UI.lbMenu.hidden = true;
    UI.lb.classList.remove('is-menu-open');
    UI.lbMoreBtn.classList.remove('is-on');
    showLightboxChrome();
}

function toggleLightboxInfo(force) {
    if (!S.lb) return;
    const show = typeof force === 'boolean' ? force : UI.lbInfo.hidden;
    closeLightboxMenu();
    UI.lbInfo.hidden = !show;
    if (show) {
        if (!S.promptReady) schedulePromptIndex();
    } else {
        cancelPromptSearch();
        ++S.promptTicket;
        clearTimeout(promptScheduleTimer);
    }
    UI.lb.classList.toggle('is-info-open', show);
    syncLightboxStage();
    UI.lbInfoBtn.classList.toggle('is-on', show);
    updateLightboxInfo();
    showLightboxChrome();
}

function syncLightboxStage() {
    if (!UI.lbStage) return;
    UI.lbStage.style.width = '';
    UI.lbStage.style.height = '';
    if (matchMedia('(max-width:820px), (pointer:coarse) and (max-height:500px)').matches || lbStageFrame) return;
    lbStageFrame = requestAnimationFrame(() => {
        lbStageFrame = 0;
        if (!UI.lbImg || UI.lb.hidden) return;
        const rect = UI.lbImg.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            UI.lbStage.style.width = `${Math.round(rect.width)}px`;
            UI.lbStage.style.height = `${Math.round(rect.height)}px`;
        }
    });
}

function syncViewerSizeButtons() {
    if (!UI.lb) return;
    const s = settings();
    UI.lb.dataset.size = s.viewerSize;
    const scale = s.viewerSize === 'custom' ? s.viewerScale : VIEWER_PRESET_SCALE[s.viewerSize];
    UI.lb.style.setProperty('--viewer-width', `${scale}vw`);
    UI.lb.style.setProperty('--viewer-height', `${Math.min(84, Math.round(27 + scale * .625))}vh`);
    UI.lbSize?.querySelectorAll('button').forEach((button) => {
        button.classList.toggle('is-on', button.dataset.size === s.viewerSize);
    });
    if (UI.lbScale) UI.lbScale.value = String(scale);
    if (UI.lbScaleValue) UI.lbScaleValue.textContent = `${scale}%`;
    syncLightboxStage();
}

function setViewerSize(size) {
    if (!VIEWER_SIZES.includes(size)) return;
    patchSettings({ viewerSize: size, viewerScale: VIEWER_PRESET_SCALE[size] });
    syncViewerSizeButtons();
    showLightboxChrome();
}

function setViewerScale(value) {
    const s = settings();
    s.viewerScale = clampInt(value, 30, 100, DEFAULTS.viewerScale);
    s.viewerSize = 'custom';
    saveSettings();
    syncViewerSizeButtons();
    showLightboxChrome();
}

function updateLightboxActions() {
    if (!S.lb || !UI.lbFav) return;
    const { entry, index } = S.lb;
    const file = S.lb.files[index];
    if (!file) return;
    const favorite = isFavorite(entry.folder, file);
    UI.lbFav.classList.toggle('is-on', favorite);
    UI.lbFav.setAttribute('aria-pressed', String(favorite));
    UI.lbFavText.textContent = favorite ? 'Убрать из избранного' : 'В избранное';
    for (const button of [UI.lbTrash, UI.lbPurge]) {
        if (!button) continue;
        button.disabled = favorite;
        button.title = favorite ? 'Сначала убери картинку из избранного' : '';
    }
}

function updateLightboxInfo() {
    if (!S.lb || !UI.infoPrompt) return;
    const { entry, index } = S.lb;
    const file = S.lb.files[index];
    if (!file) return;
    const key = keyOf(entry.folder, file);
    const st = stat.get(key);
    const when = st?.mtime ?? timestampFromName(file);
    if (UI.lbInfo.hidden) return;
    if (!generationCache.has(key)) loadGeneration(key);
    const data = promptFor(key);
    // Persist only viewed labels after merging any previous record. Scanning many chats stays read-only.
    const cached = generationCache.get(key);
    if (cached && data.model && !data.observed &&
        (cached.observed || cached.model !== data.model || cached.provider !== data.provider)) {
        const confirmed = labels(data);
        generationCache.set(key,confirmed);
        dbPut(STORES.meta,key,confirmed);
    }
    UI.infoModel.textContent = data.model || 'Не указана';
    UI.infoProvider.textContent = data.provider || 'Не указан';
    UI.infoOrigin.hidden = !data.observed;
    UI.infoOrigin.textContent = data.provider?.includes('совместимый')
        ? 'По выбору в генераторе. Указан тип API, фактический сервис неизвестен.'
        : 'По выбору в генераторе при создании картинки.';

    UI.infoName.textContent = file;
    UI.infoDate.textContent = formatDateTime(when);
    UI.infoSize.textContent = st?.size != null ? formatBytes(st.size) : '…';
    UI.infoResolution.textContent = st?.width && st?.height ? `${st.width} × ${st.height} px` : 'определяется…';
    UI.infoFolder.textContent = entry.folder;
    UI.infoAspect.textContent = data?.aspectRatio || '—';
    UI.infoRequestedSize.textContent = data?.imageSize || '—';
    UI.infoPromptRow.hidden = !data?.prompt;
    UI.infoPrompt.textContent = data?.prompt || '';
    UI.infoStyleRow.hidden = !data?.style;
    UI.infoStyle.textContent = data?.style || '';

    const ps = S.promptSearch;
    const searching = ps.running && ps.key === entry.key;
    UI.infoPromptEmpty.hidden = Boolean(data?.prompt) && !searching;
    const result = S.promptSearchResults.get(entry.key);
    const partialFailure = result && (result.failed || result.listFailed);
    UI.infoPromptEmpty.textContent = searching
        ? `Ищу в чатах персонажа… ${ps.done} из ${ps.total}`
        : !S.promptReady ? 'Ищу промт в загруженном чате…'
            : partialFailure
                ? `Промт не найден в ${result.checked} чатах. Не удалось загрузить: чатов — ${result.failed}, списков чатов — ${result.listFailed}. Нажми «Искать заново».`
                : S.promptSearched.has(entry.key) ? 'Промт не найден в доступных чатах этого персонажа (возможно, картинка создана не из чата).'
                    : 'В текущем чате промта нет.';
    UI.infoSearch.hidden = Boolean(data.prompt && data.model && data.provider) || searching || !canSearchPrompts(entry);
    UI.infoSearch.lastChild.textContent = S.promptSearched.has(entry.key) ? 'Искать заново' : 'Искать во всех чатах персонажа';
    UI.infoCopy.disabled = !data?.prompt;

}

async function copyCurrentPrompt() {
    if (!S.lb) return;
    const { entry, index } = S.lb;
    const data = promptFor(keyOf(entry.folder, S.lb.files[index]));
    if (!data?.prompt) return;
    let copied = false;
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(data.prompt);
            copied = true;
        }
    } catch { /* ниже запасной локальный способ */ }
    if (!copied) {
        const field = h('textarea', { class: 'msl-copy-fallback', 'aria-hidden': 'true' });
        field.value = data.prompt;
        UI.lb.append(field);
        field.select();
        try { copied = document.execCommand('copy'); } catch { copied = false; }
        field.remove();
    }
    toast(copied ? 'success' : 'error', copied ? 'Промт скопирован' : 'Не удалось скопировать промт');
}

function openLightbox(index) {
    const e = S.current;
    if (!e) return;
    const files = S.pinFiles.slice();
    if (!files.length) return;
    S.lb = { entry: e, index: Math.min(Math.max(0, index), files.length - 1), files };
    UI.lbInfo.hidden = true;
    UI.lbMenu.hidden = true;
    UI.lb.classList.remove('is-info-open', 'is-menu-open');
    UI.lbInfoBtn.classList.remove('is-on');
    UI.lbMoreBtn.classList.remove('is-on');
    UI.lb.hidden = false;
    updateLightbox();
    showLightboxChrome();
    UI.lbClose.focus();
}

function closeLightbox() {
    cancelPromptSearch();
    ++S.promptTicket;
    clearTimeout(promptScheduleTimer);
    ++lbLoadToken;
    clearTimeout(lbPreloadTimer);
    clearTimeout(S.lbUiTimer);
    S.lb = null;
    UI.lb.hidden = true;
    UI.lbInfo.hidden = true;
    UI.lbMenu.hidden = true;
    UI.lb.classList.remove('is-info-open', 'is-menu-open');
    UI.lbInfoBtn.classList.remove('is-on');
    UI.lbMoreBtn.classList.remove('is-on');
    UI.lbImg.classList.remove('is-loading');
    UI.lbImg.onload = null;
    UI.lbImg.onerror = null;
    UI.lbImg.removeAttribute('src');
    UI.infoPrompt.textContent = '';
    UI.infoStyle.textContent = '';
}

function bindGallerySwipes(surface) {
    const grid = surface === UI.body;
    const active = () => S.open && !S.confirmDone && (grid
        ? S.view === 'grid' && !S.lb && !S.trashOpen && UI.settings.hidden
        : !!S.lb);
    let start = null;
    const reset = () => { start = null; };
    const canSwipe = () => grid ? !UI.prevPage.disabled || !UI.nextPage.disabled : S.lb && S.lb.files.length > 1 && !S.confirmDone
        && UI.lbMenu.hidden && UI.lbInfo.hidden;

    surface.addEventListener('touchstart', ev => {
        reset();
        if (ev.touches.length !== 1 || !active()) return;
        const button = ev.target.closest('button');
        if (grid) {
            if (button || !canSwipe()) return;
        } else if (button) {
            if (button !== UI.lbPrev && button !== UI.lbNext && button !== UI.lbInfoBtn) return;
        } else if (!canSwipe() || (ev.target !== UI.lbImg && ev.target !== UI.lbStage)) return;
        const p = ev.touches[0];
        start = { id: p.identifier, x: p.clientX, y: p.clientY, view: S.lb, index: grid ? S.page : S.lb.index, button };
        ev.stopPropagation();
    }, { passive: true });

    surface.addEventListener('touchmove', ev => {
        if (!start) return;
        ev.stopPropagation();
        const p = ev.touches[0];
        if (ev.touches.length !== 1 || p.identifier !== start.id) return reset();
        const dy = Math.abs(p.clientY - start.y);
        if (start.button && Math.abs(p.clientX - start.x) > 10) return reset();
        if (dy > 10 && dy > Math.abs(p.clientX - start.x)) reset();
    }, { passive: true });

    surface.addEventListener('touchcancel', reset, { passive: true });
    surface.addEventListener('touchend', ev => {
        if (!start) return;
        const from = start;
        reset();
        ev.stopPropagation();
        if (ev.touches.length || ev.changedTouches.length !== 1 || !active()
            || S.lb !== from.view || (grid ? S.page : S.lb.index) !== from.index) return;
        const p = ev.changedTouches[0];
        const dx = p.clientX - from.x;
        if (p.identifier !== from.id) return;
        if (from.button) {
            // Chromium can suppress the first synthesized click after a fling.
            if (!ev.cancelable || Math.abs(dx) > 10 || Math.abs(p.clientY - from.y) > 10) return;
            ev.preventDefault();
            from.button.click();
            return;
        }
        if (!canSwipe() || Math.abs(dx) < 36 || Math.abs(dx) < 1.4 * Math.abs(p.clientY - from.y)) return;
        if (ev.cancelable) ev.preventDefault();
        if (grid) (dx < 0 ? UI.nextPage : UI.prevPage).click();
        else stepLightbox(dx < 0 ? 1 : -1);
    }, { passive: false });
}

function stepLightbox(dir) {
    if (!S.lb) return;
    const n = S.lb.files.length;
    S.lb.index = (S.lb.index + dir + n) % n;
    closeLightboxMenu();
    updateLightbox();
    showLightboxChrome();
}

function updateLightbox() {
    if (!S.lb) return;
    const { entry, index, files } = S.lb;
    const f = files[index];
    const key = keyOf(entry.folder, f);
    const url = urlOf(entry.folder, f);
    const token = ++lbLoadToken;
    clearTimeout(lbPreloadTimer);

    UI.lbImg.classList.add('is-loading');
    UI.lbImg.onload = () => {
        if (token !== lbLoadToken || !S.lb) return;
        UI.lbImg.classList.remove('is-loading');
        rememberDimensions(entry.folder, f, UI.lbImg.naturalWidth, UI.lbImg.naturalHeight);
        updateLightboxInfo();
        syncLightboxStage();
    };
    UI.lbImg.onerror = () => {
        if (token !== lbLoadToken) return;
        UI.lbImg.classList.remove('is-loading');
        UI.infoResolution.textContent = 'не удалось загрузить';
    };
    UI.lbImg.src = url;
    UI.lbCount.textContent = `${index + 1} / ${files.length}`;
    UI.lbFile.textContent = f;
    UI.lbMeta.textContent = capText(entry, f);
    UI.lbOpen.href = url;
    const single = files.length < 2;
    UI.lbPrev.hidden = single;
    UI.lbNext.hidden = single;
    syncViewerSizeButtons();
    updateLightboxActions();
    updateLightboxInfo();

    const cached = stat.get(key);
    if (!cached || (cached.size == null && cached.mtime == null)) {
        headStat(entry.folder, f).then((res) => {
            stat.set(key, { ...stat.get(key), ...res });
            S.touched.add(entry.key);
            scheduleMetaUpdate();
            persistStats();
            if (S.lb && S.lb.entry === entry && S.lb.files[S.lb.index] === f) {
                UI.lbMeta.textContent = capText(entry, f);
                updateLightboxInfo();
            }
        });
    }

    // Только одна следующая картинка и только после паузы: никакого пакета
    // тяжёлых оригиналов одновременно с открытием просмотра.
    if (!single) {
        lbPreloadTimer = setTimeout(() => {
            if (token !== lbLoadToken || !S.lb) return;
            const next = files[(index + 1) % files.length];
            if (next && next !== f) new Image().src = urlOf(entry.folder, next);
        }, 700);
    }
}

function trashFromLightbox() {
    if (!S.lb) return;
    closeLightboxMenu();
    const { entry, index, files } = S.lb;
    const { added } = trashFiles(entry, [files[index]]);
    if (!added || !S.lb) return;
    S.lb.files = orderedPinFiles(entry);
    if (!S.lb.files.length) { closeLightbox(); return; }
    S.lb.index = Math.min(index, S.lb.files.length - 1);
    updateLightbox();
}

async function deleteFromLightbox() {
    if (!S.lb) return;
    closeLightboxMenu();
    const { entry, index, files } = S.lb;
    const f = files[index];
    if (isFavorite(entry.folder, f)) {
        toast('info', 'Сначала убери картинку из избранного');
        return;
    }
    const ok = await confirmDialog('Окончательно удалить эту картинку с диска? Восстановить её будет нельзя.', 'Удалить навсегда');
    if (!ok || !S.lb || S.lb.entry !== entry || S.lb.files[S.lb.index] !== f) return;
    const viewer = S.lb;
    const { ok: done } = await deleteFiles(entry, [f]);
    if (!done || S.lb !== viewer) return;
    S.lb.files = orderedPinFiles(entry);
    if (!S.lb.files.length) { closeLightbox(); return; }
    S.lb.index = Math.min(index, S.lb.files.length - 1);
    updateLightbox();
}

/* ============================================================
 * Подтверждение
 * ============================================================ */
function confirmDialog(text, okText) {
    return new Promise((resolve) => {
        if (S.confirmDone) return resolve(false);
        const box = UI.confirm;
        box.querySelector('.msl-confirm-text').textContent = text;
        UI.confirmOk.textContent = okText || 'Да';
        box.hidden = false;
        UI.confirmOk.focus();
        const done = (value) => {
            box.hidden = true;
            S.confirmDone = null;
            resolve(value);
        };
        S.confirmDone = done;
        UI.confirmOk.onclick = () => done(true);
        UI.confirmCancel.onclick = () => done(false);
    });
}

/* ============================================================
 * Панель «внешний вид» (карандаш)
 * ============================================================ */
function openSettings() {
    closeTrash();
    closeSortMenus();
    renderSettings();
    UI.settings.hidden = false;
    UI.editBtn.classList.add('is-on');
}

function closeSettings() {
    if (!UI.settings) return;
    UI.settings.hidden = true;
    UI.editBtn.classList.remove('is-on');
}

function patchSettings(patch, { rerender = false } = {}) {
    Object.assign(settings(), patch);
    saveSettings();
    applyAppearance();
    if (rerender) {
        if (S.view === 'grid') renderGrid();
    }
}

function segmented(options, current, onPick) {
    const box = h('div', { class: 'msl-seg' });
    for (const [value, label] of options) {
        box.append(h('button', {
            type: 'button',
            class: value === current ? 'is-on' : '',
            'aria-pressed': String(value === current),
            onclick: (event) => {
                if (event.currentTarget.classList.contains('is-on')) return;
                for (const button of box.children) {
                    const active = button === event.currentTarget;
                    button.classList.toggle('is-on', active);
                    button.setAttribute('aria-pressed', String(active));
                }
                onPick(value);
            },
            dataset: { v: String(value) },
        }, label));
    }
    return box;
}

function toggleRow(label, key) {
    const s = settings();
    return h('label', { class: 'msl-switch' },
        h('input', {
            type: 'checkbox',
            checked: s[key] ? true : null,
            onchange: (ev) => patchSettings({ [key]: ev.target.checked }, { rerender: false }),
        }),
        h('span', { class: 'msl-switch-ui' }),
        h('span', null, label));
}

function renderSettings() {
    const s = settings();
    const themeBox = h('div', { class: 'msl-themes' });
    const themeCurrent = h('span', { class: 'msl-theme-current' }, THEMES.find((t) => t.id === s.theme)?.name || THEMES[0].name);
    for (const t of THEMES) {
        const swatch = t.sw.map((color, index) => `${color} ${index * 100 / t.sw.length}% ${(index + 1) * 100 / t.sw.length}%`).join(',');
        themeBox.append(h('button', {
            type: 'button',
            class: `msl-theme${t.id === s.theme ? ' is-on' : ''}`,
            title: t.name,
            onclick: () => {
                patchSettings({ theme: t.id, accent: '' });
                accent.value = t.sw[1];
                themeCurrent.textContent = t.name;
                themeBox.querySelectorAll('.msl-theme').forEach((b) => b.classList.toggle('is-on', b.dataset.id === t.id));
            },
            dataset: { id: t.id },
        },
        h('span', { class: 'msl-theme-sw', style: `background:linear-gradient(135deg,${swatch})` }),
        h('span', null, t.name)));
    }

    const themeDetails = h('details', { class: 'msl-theme-details' },
        h('summary', null,
            h('span', { class: 'msl-theme-summary-title' }, 'Темы'),
            themeCurrent,
            h('span', { class: 'msl-theme-count' }, String(THEMES.length))),
        themeBox);

    const accent = h('input', {
        type: 'color',
        value: s.accent || '#2b9a8c',
        oninput: (ev) => patchSettings({ accent: ev.target.value }),
    });

    const radius = h('input', {
        type: 'range', min: '0', max: '28', step: '1', value: String(s.radius),
        oninput: (ev) => { patchSettings({ radius: Number(ev.target.value) }); radiusVal.textContent = `${ev.target.value} px`; },
    });
    const radiusVal = h('span', { class: 'msl-val' }, `${s.radius} px`);

    UI.settingsBody.replaceChildren(
        h('section', { class: 'msl-panel-presets' },
            h('h4', null, 'Размер панели'),
            segmented(PANEL_SIZES.map(n => [n, `${n}%`]), s.panelSize,
                (v) => patchSettings({ panelSize: v }, { rerender: true }))),
        h('section', { class: 'msl-theme-section' }, themeDetails, toggleRow('Добавить градиент', 'gradient')),
        h('section', null,
            h('h4', null, 'Акцентный цвет'),
            h('div', { class: 'msl-inline' }, accent,
                h('button', {
                    type: 'button', class: 'msl-link',
                    onclick: () => { patchSettings({ accent: '' }); accent.value = '#2b9a8c'; },
                }, 'как в теме'))),
        h('section', null,
            h('h4', null, 'Сколько персонажей в ряд'),
            segmented([[3, '3'], [4, '4'], [5, '5'], [6, '6']], s.cols, (v) => patchSettings({ cols: Number(v) }, { rerender: true }))),
        h('section', null,
            h('h4', null, 'Сколько рядов на странице'),
            segmented([[2, '2'], [3, '3'], [4, '4']], s.rows, (v) => patchSettings({ rows: Number(v) }, { rerender: true }))),
        h('section', null,
            h('h4', null, 'Обложка пина'),
            segmented([['collage', 'Коллаж из 3'], ['pair', 'Коллаж из 2'], ['single', 'Одна']], s.cover,
                (v) => patchSettings({ cover: v }, { rerender: true }))),
        h('section', null, h('h4', null, 'Скругление карточек'), h('div', { class: 'msl-inline' }, radius, radiusVal)),
        h('section', null,
            h('h4', null, 'Что показывать под обложкой'),
            toggleRow('Имя персонажа', 'showName'),
            toggleRow('Количество картинок', 'showCount'),
            toggleRow('Дата последней генерации', 'showDate'),
            toggleRow('Вес папки', 'showSize')),
        h('section', null,
            h('h4', null, 'Размер картинки при просмотре'),
            segmented([['small', 'Малый'], ['medium', 'Средний'], ['large', 'Крупный']], s.viewerSize,
                (v) => setViewerSize(v)),
            h('p', { class: 'msl-hint' }, 'Средний размер не раскрывает картинку на весь экран. Его можно быстро сменить и в самом просмотре.')),
        h('section', null,
            h('h4', null, 'Поведение'),
            toggleRow('Открывать персонажа текущего чата', 'autoOpen')),
        h('section', null,
            h('h4', null, 'Кнопка на экране'),
            toggleRow('Плавающая кнопка галереи', 'fab'),
            h('p', { class: 'msl-hint' }, 'Если выключить, галерею можно открыть кнопкой в настройках расширений.')),
        h('section', null,
            h('details', { class: 'msl-author-box' },
                h('summary', null,
                    h('span', null, `Автор: ${AUTHOR.name}`),
                    h('span', { class: `msl-author-status ${authorshipIsIntact() ? 'is-valid' : 'is-invalid'}` },
                        authorshipIsIntact() ? 'подпись проверена' : 'подпись повреждена')),
                h('p', null, `${AUTHOR.project} · локальная атрибуция без сетевых запросов.`),
                h('p', { class: 'msl-hint' }, 'Подтверждение автора и правила использования: AUTHORSHIP.md и LICENSE.'),
                h('code', { class: 'msl-author-signature' }, AUTHOR_SIGNATURE))),
        h('section', null,
            h('button', {
                type: 'button', class: 'msl-btn',
                onclick: () => {
                    const keep = { sort: settings().sort, pinSort: settings().pinSort, favorites: [...settings().favorites], trash: [...settings().trash] };
                    Object.assign(settings(), DEFAULTS, keep);
                    saveSettings();
                    applyAppearance();
                    renderSettings();
                    if (S.view === 'grid') renderGrid();
                },
            }, 'Сбросить внешний вид')));
}

/* ============================================================
 * Открытие / закрытие
 * ============================================================ */
function dismissLayer() {
    if (closeSortMenus()) return;
    if (S.confirmDone) S.confirmDone(false);
    else if (S.lb && !UI.lbMenu.hidden) closeLightboxMenu();
    else if (S.lb && !UI.lbInfo.hidden) toggleLightboxInfo(false);
    else if (S.lb) closeLightbox();
    else if (S.trashOpen) closeTrash(true);
    else if (!UI.settings.hidden) closeSettings();
    else if (S.view === 'pin') backToGrid();
    else closePanel();
}

function onKeydown(ev) {
    if (!S.open) return;
    if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        dismissLayer();
        return;
    }
    const target = ev.composedPath?.()[0] || ev.target;
    if (S.lb && target === UI.lbScale && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Delete'].includes(ev.key)) return;
    if (S.lb && !S.confirmDone && !target?.isContentEditable && !/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '')) {
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); stepLightbox(-1); }
        else if (ev.key === 'ArrowRight') { ev.preventDefault(); stepLightbox(1); }
        else if (ev.key === 'Delete') { ev.preventDefault(); if (ev.shiftKey) deleteFromLightbox(); else trashFromLightbox(); }
    }
}

function syncViewport() {
    if (!S.open || !UI.root) return;
    const view = window.visualViewport;
    UI.root.style.setProperty('--msl-window-width', (view?.width || innerWidth) + 'px');
    UI.root.style.setProperty('--msl-window-height', (view?.height || innerHeight) + 'px');
}

function openPanel() {
    ensureUI();
    if (!UI.stylesReady) {
        UI.pendingOpen = true;
        if (!UI.sheet) {
            const href = new URL('./style.css?v=0.5.7', import.meta.url).href;
            UI.sheet = h('link', {
                rel: 'stylesheet', href,
                onload: () => {
                    UI.stylesReady = true;
                    if (UI.pendingOpen) openPanel();
                },
                onerror: () => {
                    UI.sheet.remove();
                    UI.sheet = null;
                    if (UI.pendingOpen) toast('error', 'Не загрузились стили галереи. Проверьте файл style.css и откройте галерею ещё раз.');
                    UI.pendingOpen = false;
                },
            });
            UI.shadow.prepend(UI.sheet);
        }
        return;
    }
    UI.pendingOpen = false;
    if (S.open) return;
    S.open = true;
    loadStatCache();
    S.autoOpenPending = !!settings().autoOpen;
    UI.root.hidden = false;
    syncViewport();
    // Top layer escapes transformed/contained ancestors, even inside a themed Tavern.
    if (!UI.root.open) {
        if (typeof UI.root.showModal === 'function') UI.root.showModal();
        else UI.root.setAttribute('open','');
    }
    applyAppearance();
    document.addEventListener('keydown', onKeydown, true);
    if (S.autoOpenPending && !currentCharacter()) {
        S.view = 'grid';
        S.current = null;
        applyView();
    }
    if (!tryAutoOpenCurrent()) {
        if (S.view === 'grid') renderGrid();
        else renderPin();
    }
    schedulePromptIndex();
    if (!S.scanned || S.dirty || Date.now() - S.lastScan > STALE_MS) scan();
    else runStatQueue();
    if (window.innerWidth > 820 && !matchMedia('(pointer:coarse)').matches && S.view === 'grid') UI.search.focus({ preventScroll: true });
}

function closePanel() {
    UI.pendingOpen = false;
    if (!S.open) return;
    S.confirmDone?.(false);
    cancelPromptSearch();
    if (S.lb) closeLightbox();
    closeSortMenus();
    closeTrash();
    closeSettings();
    S.open = false;
    scanController?.abort();
    if (S.scanning) S.dirty = true;
    scanController = null;
    S.scanning = false;
    setScanning(false);
    pinObserver?.disconnect();
    stopThumbs();
    S.promptStore.clear();
    S.promptIndex.clear();
    S.promptSearched.clear();
    S.promptSearchResults.clear();
    S.autoOpenPending = false;
    ++S.promptTicket;
    clearTimeout(promptScheduleTimer);
    drainStatQueue();
    UI.root.hidden = true;
    if (UI.root.open) UI.root.close?.();
    UI.root.removeAttribute('open');
    document.removeEventListener('keydown', onKeydown, true);
}

function setScanning(on) {
    UI.rescan?.classList.toggle('is-spinning', on);
    if (UI.rescan) UI.rescan.disabled = on;
}

/* ============================================================
 * Сборка интерфейса
 * ============================================================ */
function ensureUI() {
    if (S.built) return;
    S.built = true;

    UI.search = h('input', {
        id: 'msl-pin-search', type: 'search', placeholder: 'Поиск по персонажам', autocomplete: 'off', spellcheck: 'false',
        'aria-label': 'Поиск по персонажам',
    });
    let searchTimer = 0;
    UI.search.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { S.query = UI.search.value; S.page = 1; renderGrid(); }, 120);
    });
    UI.searchBox = h('label', { id: 'msl-pin-searchbox', class: 'msl-search' }, icon('search', 18), UI.search);

    UI.sort = makeSortDropdown(SORTS, settings().sort, (value) => {
        patchSettings({ sort: value });
        if (byWeight(value)) requestSizes(S.entries);
        S.page = 1;
        renderGrid();
    }, 'Сортировка персонажей', 'msl-grid-sort');
    UI.pinSort = makeSortDropdown(PIN_SORTS, settings().pinSort, (value) => {
        patchSettings({ pinSort: value });
        renderPin();
    }, 'Сортировка изображений персонажа', 'msl-pin-sort');
    UI.pinSort.hidden = true;

    UI.back = h('button', { class: 'msl-ib', type: 'button', title: 'Назад ко всем персонажам', hidden: true, onclick: backToGrid }, icon('back'));
    UI.titleAvatar = h('img', { class: 'msl-title-avatar', alt: '', hidden: true });
    UI.titleName = h('div', { class: 'msl-title-name' });
    UI.titleMeta = h('div', { class: 'msl-title-meta' });
    UI.title = h('div', { class: 'msl-title', hidden: true }, UI.titleAvatar, h('div', { class: 'msl-title-text' }, UI.titleName, UI.titleMeta));
    UI.summaryText = h('span', null, 'Сведения о генерациях загружаются…');
    UI.summaryButton = h('button', {
        class: 'msl-summary-main', type: 'button', title: 'Открыть последнюю генерацию',
        onclick: () => { if (UI.summaryButton.dataset.key) openPin(UI.summaryButton.dataset.key); },
    }, UI.summaryText);
    UI.summaryStats = h('button', { type:'button', class: 'msl-summary-stats',
        title:'Рассчитать общий вес картинок', onclick:() => { requestSizes(S.entries); updateSummary(); },
    }, '0 фото');
    UI.summary = h('div', { class: 'msl-summary' }, UI.summaryButton, UI.summaryStats);

    UI.selToggle = h('button', {
        class: 'msl-ib', type: 'button', title: 'Выбрать несколько', hidden: true,
        onclick: () => setSelectMode(!S.selectMode),
    }, icon('select'));
    UI.trashCount = h('span', { class: 'msl-trash-count', hidden: true }, '0');
    UI.trashBtn = h('button', {
        class: 'msl-ib msl-trash-btn', type: 'button', title: 'Корзина', onclick: openTrash,
    }, icon('trash'), UI.trashCount);
    UI.editBtn = h('button', {
        class: 'msl-ib', type: 'button', title: 'Внешний вид',
        onclick: () => { if (UI.settings.hidden) openSettings(); else closeSettings(); },
    }, icon('pencil'));
    UI.rescan = h('button', {
        class: 'msl-ib', type: 'button', title: 'Пересканировать все папки',
        onclick: () => { schedulePromptIndex(); scan(); },
    }, icon('rescan'));
    UI.closeBtn = h('button', { class: 'msl-ib', type: 'button', title: 'Закрыть', onclick: closePanel }, icon('close'));

    UI.toolbar = h('div', { class: 'msl-top' }, UI.searchBox, UI.sort);
    UI.actions = h('div', { class: 'msl-actions' }, UI.selToggle, UI.trashBtn, UI.editBtn, UI.rescan, UI.closeBtn);
    UI.head = h('header', { class: 'msl-head' },
        h('div', { class: 'msl-command' },
            UI.back, UI.title, UI.summary, UI.pinSort, h('span', { class: 'msl-spacer' }), UI.actions),
        UI.toolbar);

    UI.grid = h('div', { class: 'msl-grid' });
    UI.empty = h('div', { class: 'msl-empty', hidden: true });

    UI.pinList = h('div', { class: 'msl-masonry' });
    UI.pinMore = h('div', { class: 'msl-more', hidden: true },
        h('button', { type: 'button', class: 'msl-btn', onclick: appendPinChunk }, 'Показать ещё'));
    UI.pinEmpty = h('div', { class: 'msl-empty', hidden: true }, 'В этой папке пока пусто. Здесь появятся картинки, которые вы сгенерируете в чатах с этим персонажем.');
    UI.pin = h('div', { class: 'msl-pinview', hidden: true }, UI.pinEmpty, UI.pinList, UI.pinMore);

    UI.body = h('main', { class: 'msl-body' }, UI.grid, UI.empty, UI.pin);

    UI.prevPage = h('button', {
        class: 'msl-ib msl-round', type: 'button', title: 'Назад',
        onclick: () => { S.page--; renderGrid(); UI.body.scrollTop = 0; },
    }, icon('prev', 16));
    UI.nextPage = h('button', {
        class: 'msl-ib msl-round', type: 'button', title: 'Вперёд',
        onclick: () => { S.page++; renderGrid(); UI.body.scrollTop = 0; },
    }, icon('next', 16));
    UI.pageNum = h('span', { class: 'msl-pagenum' }, '1 / 1');
    UI.pager = h('div', { class: 'msl-pager' }, UI.prevPage, UI.pageNum, UI.nextPage);

    UI.selCount = h('span', { class: 'msl-selcount' }, 'Выбрано: 0');
    UI.selTrash = h('button', {
        type: 'button', class: 'msl-btn', disabled: true, onclick: trashSelected,
    }, icon('trash', 16), ' В корзину');
    UI.selDelete = h('button', {
        type: 'button', class: 'msl-btn msl-danger', disabled: true,
        onclick: () => askDelete(S.current, [...S.selected]),
    }, 'Удалить навсегда');
    UI.selbar = h('div', { class: 'msl-selbar', hidden: true },
        UI.selCount,
        h('button', {
            type: 'button', class: 'msl-btn',
            onclick: () => {
                visibleFiles(S.current).forEach((f) => S.selected.add(f));
                UI.pinList.querySelectorAll('.msl-item').forEach((el) => el.classList.add('is-selected'));
                updateSelbar();
            },
        }, 'Выбрать все'),
        h('button', {
            type: 'button', class: 'msl-btn',
            onclick: () => {
                S.selected.clear();
                UI.pinList.querySelectorAll('.msl-item.is-selected').forEach((el) => el.classList.remove('is-selected'));
                updateSelbar();
            },
        }, 'Снять выбор'),
        UI.selTrash, UI.selDelete);
    UI.foot = h('footer', { class: 'msl-foot' }, UI.pager, UI.selbar);

    UI.settingsBody = h('div', { class: 'msl-settings-body' });
    UI.settingsResize = h('div', {
        class: 'msl-settings-resize', role: 'separator', tabindex: '0',
        'aria-label': 'Ширина панели внешнего вида', 'aria-orientation': 'vertical',
        'aria-valuemin': '240', 'aria-valuemax': '760',
        title: 'Потяни за левый край. Двойной клик — вернуть ширину.',
    });
    UI.settingsContent = h('div', { class: 'msl-settings-content' },
        h('div', { class: 'msl-settings-head' }, h('b', null, 'Внешний вид'),
            h('button', { class: 'msl-ib', type: 'button', title: 'Закрыть', onclick: closeSettings }, icon('close', 18))),
        UI.settingsBody);
    UI.settings = h('aside', { class: 'msl-settings', hidden: true }, UI.settingsResize, UI.settingsContent);
    bindSettingsResize();

    UI.trashClose = h('button', {
        class: 'msl-ib', type: 'button', title: 'Закрыть корзину', onclick: () => closeTrash(true),
    }, icon('close', 18));
    UI.trashSummary = h('span', { class: 'msl-trash-summary' }, '0 фото');
    UI.trashGrid = h('div', { class: 'msl-trash-grid' });
    UI.trashEmpty = h('div', { class: 'msl-trash-empty' },
        h('span', { class: 'msl-trash-empty-icon' }, icon('trash', 34)),
        h('h3', null, 'Корзина пуста'),
        h('p', null, 'Удалённые из галереи картинки появятся здесь. Пока они в корзине, файлы остаются на диске.'));
    UI.trashRestoreAll = h('button', {
        type: 'button', class: 'msl-btn', onclick: () => restoreTrash(trashRecords()),
    }, 'Восстановить всё');
    UI.trashPurgeAll = h('button', {
        type: 'button', class: 'msl-btn msl-danger', onclick: () => purgeTrashRecords(trashRecords()),
    }, icon('trash', 15), 'Очистить корзину');
    UI.trashFoot = h('footer', { class: 'msl-trash-foot' }, UI.trashSummary,
        h('div', { class: 'msl-trash-foot-actions' }, UI.trashRestoreAll, UI.trashPurgeAll));
    UI.trashView = h('section', {
        class: 'msl-trash-view', hidden: true, role: 'dialog', 'aria-label': 'Корзина изображений',
    },
        h('header', { class: 'msl-trash-head' },
            h('div', null, h('h2', null, 'Корзина'),
                h('p', null, 'Файлы скрыты из галереи, но пока остаются на диске.')),
            UI.trashClose),
        h('div', { class: 'msl-trash-body' }, UI.trashEmpty, UI.trashGrid),
        UI.trashFoot);
    UI.confirmOk = h('button', { type: 'button', class: 'msl-btn msl-danger' }, 'Да');
    UI.confirmCancel = h('button', { type: 'button', class: 'msl-btn' }, 'Отмена');
    UI.confirm = h('div', { class: 'msl-confirm', hidden: true, role: 'alertdialog' },
        h('div', { class: 'msl-confirm-box' },
            h('p', { class: 'msl-confirm-text' }),
            h('div', { class: 'msl-confirm-btns' }, UI.confirmCancel, UI.confirmOk)));

    const panel = h('section', { class: 'msl-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Галерея' },
        UI.head, UI.body, UI.foot, UI.settings);
    panel.append(UI.trashView);

    UI.lbImg = h('img', { class: 'msl-lb-img', alt: '', draggable: 'false', decoding: 'async', fetchpriority: 'high' });
    UI.lbCount = h('span', { class: 'msl-lb-count' });
    UI.lbFile = h('span', { class: 'msl-lb-file' });
    UI.lbMeta = h('span', { class: 'msl-lb-meta' });
    UI.lbClose = h('button', { class: 'msl-ib', type: 'button', title: 'Закрыть', onclick: closeLightbox }, icon('close', 20));
    UI.lbPrev = h('button', { class: 'msl-lb-nav msl-lb-chrome msl-prev', type: 'button', title: 'Предыдущая', onclick: () => stepLightbox(-1) }, icon('prev', 22));
    UI.lbNext = h('button', { class: 'msl-lb-nav msl-lb-chrome msl-next', type: 'button', title: 'Следующая', onclick: () => stepLightbox(1) }, icon('next', 22));

    UI.lbFavText = h('span', null, 'В избранное');
    UI.lbFav = h('button', {
        class: 'msl-menu-item', type: 'button', 'aria-pressed': 'false',
        onclick: () => {
            if (!S.lb) return;
            const { entry, index, files } = S.lb;
            toggleFavorite(entry.folder, files[index]);
        },
    }, icon('star', 17), UI.lbFavText);
    UI.lbOpen = h('a', { class: 'msl-menu-item', target: '_blank', rel: 'noopener' }, icon('external', 17), h('span', null, 'Открыть оригинал'));
    UI.lbTrash = h('button', { class: 'msl-menu-item', type: 'button', onclick: trashFromLightbox }, icon('trash', 17), h('span', null, 'В корзину'));
    UI.lbPurge = h('button', { class: 'msl-menu-item is-danger', type: 'button', onclick: deleteFromLightbox }, icon('trash', 17), h('span', null, 'Удалить навсегда'));
    UI.lbMenu = h('div', { class: 'msl-lb-menu', hidden: true }, UI.lbFav, UI.lbOpen, UI.lbTrash, UI.lbPurge);
    UI.lbMoreBtn = h('button', {
        class: 'msl-ib', type: 'button', title: 'Действия с картинкой', 'aria-label': 'Действия с картинкой',
        onclick: () => {
            if (UI.lbMenu.hidden) {
                UI.lbMenu.hidden = false;
                UI.lb.classList.add('is-menu-open');
                UI.lbMoreBtn.classList.add('is-on');
                updateLightboxActions();
                showLightboxChrome();
            } else closeLightboxMenu();
        },
    }, icon('more', 21));
    UI.lbInfoBtn = h('button', {
        class: 'msl-ib', type: 'button', title: 'Больше информации', 'aria-label': 'Больше информации',
        onclick: () => toggleLightboxInfo(),
    }, icon('info', 21));
    UI.lbTools = h('div', { class: 'msl-lb-tools' },
        UI.lbInfoBtn, h('div', { class: 'msl-lb-more-wrap' }, UI.lbMoreBtn, UI.lbMenu));

    UI.lbSize = h('div', { class: 'msl-seg msl-lb-size' },
        [['small', 'Малый'], ['medium', 'Средний'], ['large', 'Крупный']].map(([value, label]) => h('button', {
            type: 'button', dataset: { size: value }, onclick: () => setViewerSize(value),
        }, label)));
    UI.lbScale = h('input', {
        class: 'msl-viewer-scale', type: 'range', min: '30', max: '100', step: '1',
        value: String(settings().viewerScale), 'aria-label': 'Плавный размер изображения',
        oninput: (ev) => setViewerScale(Number(ev.target.value)),
    });
    UI.lbScaleValue = h('span', { class: 'msl-viewer-scale-value' }, `${settings().viewerScale}%`);
    UI.lbSizeRow = h('div', { class: 'msl-lb-size-row' }, UI.lbSize,
        h('label', { class: 'msl-lb-scale-wrap' }, UI.lbScale, UI.lbScaleValue));
    UI.lbBottom = h('div', { class: 'msl-lb-bottom msl-lb-chrome' }, UI.lbMeta, UI.lbSizeRow);

    UI.infoName = h('h3', { class: 'msl-detail-name' });
    UI.infoDate = h('b');
    UI.infoResolution = h('b');
    UI.infoSize = h('b');
    UI.infoFolder = h('b');
    UI.infoModel = h('b', { class:'msl-generation-model' });
    UI.infoProvider = h('b', { class:'msl-generation-provider' });
    UI.infoOrigin = h('p', { class:'msl-hint', hidden:true });
    UI.infoAspect = h('b');
    UI.infoRequestedSize = h('b');
    UI.infoPrompt = h('pre', { class: 'msl-prompt' });
    UI.infoStyle = h('pre', { class: 'msl-prompt' });
    UI.infoCopy = h('button', { type: 'button', class: 'msl-link', onclick: copyCurrentPrompt }, icon('copy', 14), 'Копировать');
    UI.infoPromptEmpty = h('p', { class: 'msl-hint' });
    UI.infoSearch = h('button', {
        type: 'button', class: 'msl-btn', hidden: true,
        onclick: () => { if (S.lb) { S.promptSearched.delete(S.lb.entry.key); searchPromptsInChats(S.lb.entry); } },
    }, icon('search', 16), 'Искать во всех чатах персонажа');
    const detailRow = (label, value) => h('div', { class: 'msl-detail-row' }, h('span', null, label), value);
    UI.infoPromptRow = h('section', { class: 'msl-info-section' },
        h('div', { class: 'msl-info-section-head' }, h('h4', null, 'Промт'), UI.infoCopy), UI.infoPrompt);
    UI.infoStyleRow = h('section', { class: 'msl-info-section' }, h('h4', null, 'Стиль'), UI.infoStyle);
    UI.lbInfo = h('aside', { class: 'msl-lb-info', hidden: true, 'aria-label': 'Информация об изображении' },
        h('div', { class: 'msl-settings-head' }, h('b', null, 'Об изображении'),
            h('button', { class: 'msl-ib', type: 'button', title: 'Закрыть информацию', onclick: () => toggleLightboxInfo(false) }, icon('close', 18))),
        h('div', { class: 'msl-detail-body' },
            UI.infoName,
            detailRow('Модель', UI.infoModel),
            detailRow('Провайдер', UI.infoProvider),
            UI.infoOrigin,
            detailRow('Дата и время файла', UI.infoDate),
            detailRow('Разрешение', UI.infoResolution),
            detailRow('Вес', UI.infoSize),
            detailRow('Папка', UI.infoFolder),
            detailRow('Соотношение сторон в промте', UI.infoAspect),
            detailRow('Запрошенный размер', UI.infoRequestedSize),
            UI.infoPromptRow, UI.infoStyleRow, UI.infoPromptEmpty, UI.infoSearch,
            h('p', { class: 'msl-hint' }, 'Если генератор не сохранил название, оно может быть неизвестно. Поиск по другим чатам запускается только кнопкой.')));

    UI.lbStage = h('div', { class: 'msl-lb-stage' },
        h('div', { class: 'msl-lb-top msl-lb-chrome' }, UI.lbCount, UI.lbFile, h('span', { class: 'msl-spacer' }), UI.lbTools, UI.lbClose),
        UI.lbPrev, UI.lbImg, UI.lbNext);
    UI.lb = h('div', { class: 'msl-lb is-ui-visible', hidden: true }, UI.lbStage, UI.lbBottom, UI.lbInfo);
    bindGallerySwipes(UI.body);
    bindGallerySwipes(UI.lb);
    for (const eventName of ['pointermove', 'pointerdown', 'focusin']) UI.lb.addEventListener(eventName, showLightboxChrome);
    UI.lb.addEventListener('click', (ev) => {
        if (!ev.target.closest('.msl-lb-more-wrap') && !UI.lbMenu.hidden) closeLightboxMenu();
        if (ev.target === UI.lb) closeLightbox();
    });

    const backdrop = h('div', { class: 'msl-backdrop', onclick: () => { if (S.trashOpen) closeTrash(); else if (S.view === 'pin') backToGrid(); else closePanel(); } });
    UI.root = h('dialog', {
        id: 'msl-pins-root', class: 'msl-pins', hidden: true, autofocus: true, 'aria-label': 'Галерея',
        dataset: { author: AUTHOR.name, authorSeal: AUTHOR_SIGNATURE },
    }, backdrop, panel, UI.lb, UI.confirm);
    UI.panel = panel;
    UI.root.addEventListener('cancel', (event) => {
        event.preventDefault();
        dismissLayer();
    });
    const host = h('msl-pin-gallery', { id: 'msl-pins-host' });
    UI.shadow = host.attachShadow({ mode: 'open' });
    UI.shadow.append(UI.root);
    document.body.append(host);
    UI.root.addEventListener('pointerdown', (ev) => {
        if (!ev.target.closest('.msl-dropdown')) closeSortMenus();
    });

    window.visualViewport?.addEventListener('resize', syncViewport);
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
        syncViewport();
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            applyAppearance();
            clampFab();
            if (S.open && S.view === 'grid') renderGrid();
            else if (S.open && S.view === 'pin') scheduleMasonryLayout();
            if (S.lb) syncLightboxStage();
        }, 120);
    });

    applyAppearance();
    applyView();
}

/* ============================================================
 * Плавающая кнопка
 * ============================================================ */
function loadFabPos() {
    try {
        const p = JSON.parse(localStorage.getItem(LS_FAB) || 'null');
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
    } catch { /* ничего */ }
    return null;
}

function placeFab(x, y) {
    const size = UI.fab.offsetWidth || 52;
    const nx = Math.min(Math.max(6, x), Math.max(6, window.innerWidth - size - 6));
    const ny = Math.min(Math.max(6, y), Math.max(6, window.innerHeight - size - 6));
    UI.fab.style.setProperty('left', `${nx}px`, 'important');
    UI.fab.style.setProperty('top', `${ny}px`, 'important');
    return { x: nx, y: ny };
}

function clampFab() {
    if (!UI.fab) return;
    const r = UI.fab.getBoundingClientRect();
    placeFab(r.left, r.top);
}

function mountFab() {
    if (UI.fab) return;
    UI.fab = h('div', {
        id: 'msl-pins-fab', class: 'msl-fab', role: 'button', tabindex: '0',
        title: 'Галерея', 'aria-label': 'Открыть галерею',
    }, icon('stack', 26));
    document.body.append(UI.fab);

    const saved = loadFabPos();
    const size = 52;
    placeFab(saved ? saved.x : window.innerWidth - size - 18, saved ? saved.y : window.innerHeight - size - 120);

    let drag = null;
    UI.fab.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        const r = UI.fab.getBoundingClientRect();
        drag = { id: ev.pointerId, sx: ev.clientX, sy: ev.clientY, ox: r.left, oy: r.top, moved: false };
        UI.fab.setPointerCapture(ev.pointerId);
    });
    UI.fab.addEventListener('pointermove', (ev) => {
        if (!drag || ev.pointerId !== drag.id) return;
        const dx = ev.clientX - drag.sx;
        const dy = ev.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) < 6) return;
        drag.moved = true;
        UI.fab.classList.add('is-dragging');
        placeFab(drag.ox + dx, drag.oy + dy);
    });
    const finish = (ev) => {
        if (!drag || ev.pointerId !== drag.id) return;
        const moved = drag.moved;
        drag = null;
        UI.fab.classList.remove('is-dragging');
        if (moved) {
            const r = UI.fab.getBoundingClientRect();
            try { localStorage.setItem(LS_FAB, JSON.stringify({ x: r.left, y: r.top })); } catch { /* ничего */ }
        } else if (ev.type === 'pointerup') {
            if (S.open) closePanel(); else openPanel();
        }
    };
    // Opening on pointerup changes the hit target before a synthetic mobile click.
    // Cancel only the compatibility click belonging to this launcher gesture.
    UI.fab.addEventListener('touchend', (ev) => {
        if (ev.cancelable && ev.touches.length === 0) ev.preventDefault();
    }, { passive: false });
    UI.fab.addEventListener('pointerup', finish);
    UI.fab.addEventListener('pointercancel', finish);
    UI.fab.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            if (S.open) closePanel(); else openPanel();
        }
    });
    UI.fab.hidden = !settings().fab;
}

/* ============================================================
 * Блок в настройках расширений таверны
 * ============================================================ */
function mountSettingsBlock() {
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host || document.getElementById('msl_pins_settings')) return !!host;

    UI.fabToggle = h('input', {
        type: 'checkbox', id: 'msl_pins_fab_toggle',
        checked: settings().fab ? true : null,
        onchange: (ev) => patchSettings({ fab: ev.target.checked }),
    });
    const block = h('div', { id: 'msl_pins_settings', class: 'extension_container' },
        h('div', { class: 'inline-drawer' },
            h('div', { class: 'inline-drawer-toggle inline-drawer-header' },
                h('b', null, 'MistraelSL Pin Gallery'),
                h('div', { class: 'inline-drawer-icon fa-solid fa-circle-chevron-down down' })),
            h('div', { class: 'inline-drawer-content' },
                h('label', { class: 'checkbox_label' }, UI.fabToggle, h('span', null, 'Плавающая кнопка галереи')),
                h('div', { class: 'menu_button menu_button_icon', onclick: openPanel }, 'Открыть галерею'),
                h('div', { class: 'msl-st-author' }, `Автор: ${AUTHOR.name}`))));
    host.append(block);
    return true;
}

/* ============================================================
 * Запуск
 * ============================================================ */
let started = false;
function start() {
    if (started) return;
    started = true;
    if (!authorshipIsIntact()) toast('warning', 'Подпись атрибуции повреждена.');
    configureCache();
    watchInlineGenerations();
    // миниатюры по дороге сообщают вес, дату и разрешение — отдельные запросы не нужны
    setMetaListener((folder, file, t) => {
        const k = keyOf(folder, file);
        const generation = labels(t.generation);
        if (generation.model || generation.provider) {
            generationCache.set(k, { ...generationCache.get(k), ...generation,
                observed: !generation.model && generationCache.get(k)?.observed });
            if (S.lb) updateLightboxInfo();
        }
        const prev = stat.get(k) || { size: null, mtime: null };
        stat.set(k, { ...prev, size: t.size ?? prev.size, mtime: t.mtime ?? prev.mtime, width: t.w, height: t.h });
        const owner = S.entries.find((x) => x.folder === folder);
        if (owner) S.touched.add(owner.key);
        scheduleMetaUpdate();
        persistStats();
    });
    mountFab();
    if (!mountSettingsBlock()) {
        let tries = 0;
        const timer = setInterval(() => {
            if (mountSettingsBlock() || ++tries > 40) clearInterval(timer);
        }, 500);
    }

    // после новой генерации данные устаревают — при следующем открытии пересканируем
    const c = ctx();
    const types = c.eventTypes || c.event_types || {};
    if (types.MESSAGE_RECEIVED) c.eventSource?.on(types.MESSAGE_RECEIVED, captureGeneration);
    for (const name of ['GENERATION_ENDED', 'MESSAGE_RECEIVED', 'IMAGE_SWIPED', 'CHARACTER_PAGE_LOADED']) {
        if (types[name] && c.eventSource) c.eventSource.on(types[name], () => { S.dirty = true; });
    }
    for (const name of ['CHAT_CHANGED', 'CHAT_LOADED', 'MESSAGE_SENT', 'MESSAGE_RECEIVED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED', 'IMAGE_SWIPED']) {
        if (!types[name] || !c.eventSource) continue;
        c.eventSource.on(types[name], () => {
            if (name === 'CHAT_CHANGED' || name === 'CHAT_LOADED') {
                S.dirty = true;
                if (S.open && settings().autoOpen) {
                    S.autoOpenPending = true;
                    tryAutoOpenCurrent();
                    scan();
                }
            }
            schedulePromptIndex();
        });
    }

    window.mslPinGallery = Object.freeze({
        author: AUTHOR.name,
        signature: AUTHOR_SIGNATURE,
        open: openPanel,
        close: closePanel,
        rescan: () => { schedulePromptIndex(); return scan(); },
    });
}

(function boot() {
    const c = ctx();
    const ready = c.eventTypes?.APP_READY;
    if (document.getElementById('extensions_settings2') || !ready || !c.eventSource) {
        start();
        return;
    }
    c.eventSource.on(ready, start);
    setTimeout(start, 4000); // на случай, если событие уже прошло
})();
