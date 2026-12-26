/* MistraelSL Pin Gallery · Copyright (c) 2026 MistraelSL. Проприетарная лицензия: см. LICENSE. */
/*
 * Миниатюры. У таверны нет своих миниатюр для сгенерированных картинок, поэтому
 * без них галерея грузила бы оригиналы по 2–6 МБ на каждую обложку — отсюда лаги.
 * Картинка уменьшается и сохраняется в IndexedDB; при следующих открытиях
 * обложки появляются быстро. На пересканировании кэш проверяется по ETag,
 * дате или размеру. HEAD-метаданные общие с галереей, без дублирующих запросов.
 */

import { dbGet, dbPut, dbDelete, dbKeys, STORES } from './db.js';
import { imageSizeFromBytes } from './imgmeta.js';
import { pngLabels } from './generation.js';

const MAX_SIDE = 520;
const QUALITY = 0.82;
const WORKERS = 3;
const URL_CACHE_LIMIT = 240;
let session = new AbortController();
const requestOptions = () => ({ signal:session.signal, mode:'same-origin', redirect:'error' });

const urlOf = (folder, file) => `user/images/${encodeURIComponent(folder)}/${encodeURIComponent(file)}`;
export const thumbKey = (folder, file) => `${folder}/${file}`;

const mem = new Map();      // key -> { url, w, h, size, mtime, etag, epoch }
const pending = new Map();  // key -> scheduled job
const queue = [];           // { key, folder, file, resolve }
const fileMeta = new Map(); // общий HEAD-кэш для галереи и миниатюр
const metaPending = new Map();
let active = 0;
let cacheEpoch = 0;
let onMeta = () => {};

export function setMetaListener(fn) { onMeta = typeof fn === 'function' ? fn : () => {}; }

function remember(key, rec, epoch = cacheEpoch) {
    if (mem.size >= URL_CACHE_LIMIT) {
        const first = mem.keys().next().value;
        const old = mem.get(first);
        mem.delete(first);
        if (old?.url) URL.revokeObjectURL(old.url);
    }
    const previous = mem.get(key);
    if (previous?.url && previous.url !== rec.url) URL.revokeObjectURL(previous.url);
    mem.set(key, { ...rec, epoch });
}

export const peek = (folder, file) => {
    const rec = mem.get(thumbKey(folder, file));
    return rec?.epoch === cacheEpoch ? rec : null;
};

function responseMeta(response) {
    const len = response.headers.get('content-length');
    const lm = response.headers.get('last-modified');
    const mtime = lm ? Date.parse(lm) : NaN;
    return {
        size: len != null && len.trim() !== '' && Number.isFinite(Number(len)) ? Number(len) : null,
        mtime: Number.isFinite(mtime) ? mtime : null,
        etag: response.headers.get('etag') || null,
        missing: response.status === 404,
    };
}

/** Один HEAD на файл для очереди метаданных и проверки миниатюры. */
export function getFileMeta(folder, file) {
    const key = thumbKey(folder, file);
    if (fileMeta.has(key)) return Promise.resolve(fileMeta.get(key));
    if (metaPending.has(key)) return metaPending.get(key);
    const epoch = cacheEpoch;
    const promise = fetch(urlOf(folder, file), { ...requestOptions(), method: 'HEAD' })
        .then((response) => response.ok ? responseMeta(response) : { size: null, mtime: null, etag: null, missing: response.status === 404 })
        .catch(() => ({ size: null, mtime: null, etag: null, missing: false }))
        .then((meta) => { if (epoch === cacheEpoch) fileMeta.set(key, meta); return meta; })
        .finally(() => { if (metaPending.get(key) === promise) metaPending.delete(key); });
    metaPending.set(key, promise);
    return promise;
}

/** Новое сканирование должно заново проверить файлы, а не вечно брать старую память. */
export function invalidateFileCache() {
    cacheEpoch++;
    fileMeta.clear();
    metaPending.clear();
}

/** Совпадение по самому сильному доступному признаку; без заголовков кэш остаётся рабочим. */
export function thumbMatchesFile(rec, meta) {
    if (!rec?.blob || meta?.missing) return false;
    if (meta?.etag && rec.etag) return meta.etag === rec.etag;
    if (meta?.mtime != null && rec.mtime != null) {
        return meta.mtime === rec.mtime && (meta.size == null || rec.size == null || meta.size === rec.size);
    }
    if (meta?.size != null && rec.size != null) return meta.size === rec.size;
    return true;
}

async function makeBlob(bitmap, w, h) {
    if (typeof OffscreenCanvas !== 'undefined') {
        const c = new OffscreenCanvas(w, h);
        c.getContext('2d').drawImage(bitmap, 0, 0, w, h);
        for (const type of ['image/webp', 'image/jpeg']) {
            try {
                const b = await c.convertToBlob({ type, quality: QUALITY });
                if (b && b.type === type) return b;
            } catch { /* пробуем следующий формат */ }
        }
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(bitmap, 0, 0, w, h);
    return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/webp', QUALITY));
}

async function generate(folder, file) {
    const res = await fetch(urlOf(folder, file), { ...requestOptions(), cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const meta = responseMeta(res);

    let dims = null;
    let generation = {};
    try {
        const bytes = new Uint8Array(await blob.slice(0, 262144).arrayBuffer());
        dims = imageSizeFromBytes(bytes);
        generation = pngLabels(bytes);
    } catch { /* ниже узнаем по декодированию */ }

    let bitmap;
    if (dims && Math.max(dims.width, dims.height) > MAX_SIDE) {
        const k = MAX_SIDE / Math.max(dims.width, dims.height);
        bitmap = await createImageBitmap(blob, {
            resizeWidth: Math.max(1, Math.round(dims.width * k)),
            resizeHeight: Math.max(1, Math.round(dims.height * k)),
            resizeQuality: 'medium',
        });
    } else {
        bitmap = await createImageBitmap(blob);
        if (!dims) dims = { width: bitmap.width, height: bitmap.height };
    }
    const w = bitmap.width;
    const h = bitmap.height;
    let out;
    try { out = await makeBlob(bitmap, w, h); }
    finally { bitmap.close?.(); }
    if (!out) throw new Error('не удалось сжать картинку');
    return {
        blob: out, generation,
        w: dims.width,
        h: dims.height,
        size: meta.size ?? blob.size,
        mtime: meta.mtime,
        etag: meta.etag,
    };
}

async function load(folder, file) {
    const key = thumbKey(folder, file);
    const epoch = cacheEpoch;
    const { signal } = session;
    const cached = await dbGet(STORES.thumbs, key);
    signal.throwIfAborted();
    // A cold GET already supplies size, date and ETag.
    const meta = cached ? await getFileMeta(folder, file) : null;
    signal.throwIfAborted();
    if (meta?.missing) return null;
    let rec = thumbMatchesFile(cached, meta) ? cached : null;
    if (!rec) {
        rec = await generate(folder, file);
        signal.throwIfAborted();
        dbPut(STORES.thumbs, key, rec);
    }
    fileMeta.set(key, { size: rec.size, mtime: rec.mtime, etag: rec.etag || null, missing: false });
    const out = { generation:rec.generation, url: URL.createObjectURL(rec.blob), w: rec.w, h: rec.h, size: rec.size, mtime: rec.mtime, etag: rec.etag || null };
    remember(key, out, epoch);
    onMeta(folder, file, out);
    return out;
}

function pump() {
    while (active < WORKERS && queue.length) {
        const job = queue.pop(); // последние запрошенные — самые нужные (то, что на экране сейчас)
        if (job.clients && !job.clients.some(img => img.isConnected && !img.closest('[hidden]'))) {
            pending.delete(job.key);
            job.resolve(null);
            continue;
        }
        active++;
        load(job.folder, job.file)
            .then(job.resolve, () => job.resolve(null))
            .finally(() => {
                active--;
                if (pending.get(job.key) === job) pending.delete(job.key);
                pump();
            });
    }
}

/** Миниатюра картинки: { url, w, h, size, mtime } или null, если не получилось. */
export function getThumb(folder, file, client) {
    const key = thumbKey(folder, file);
    const hit = mem.get(key);
    if (hit?.epoch === cacheEpoch) return Promise.resolve(hit);
    const current = pending.get(key);
    if (current) {
        if (client) current.clients?.push(client);
        else current.clients = null;
        return current.promise;
    }
    const job = { key, folder, file, clients: client ? [client] : null };
    job.promise = new Promise(resolve => { job.resolve = resolve; });
    queue.push(job);
    pending.set(key, job);
    pump();
    return job.promise;
}

export function dropThumb(folder, file) {
    const key = thumbKey(folder, file);
    const hit = mem.get(key);
    if (hit?.url) URL.revokeObjectURL(hit.url);
    mem.delete(key);
    fileMeta.delete(key);
    dbDelete(STORES.thumbs, key);
}

/** Удаляет из хранилища миниатюры файлов, которых больше нет. `valid` — Set ключей «папка/файл». */
export async function pruneThumbs(valid) {
    const keys = await dbKeys(STORES.thumbs);
    for (const k of keys) if (!valid.has(k)) {
        fileMeta.delete(k);
        dbDelete(STORES.thumbs, k);
    }
}

/**
 * Привязывает миниатюру к <img>: загрузка начнётся, когда картинка окажется
 * около экрана. Пока она грузится, у <img> стоит класс is-loading.
 * Если сжать не вышло — подставляется оригинал.
 */
let observer = null;
const watched = new WeakMap();

export function releaseThumbs(container) {
    if (!observer || !container) return;
    for (const img of container.querySelectorAll('img.is-loading')) {
        observer.unobserve(img);
        watched.delete(img);
    }
}

export function stopThumbs() {
    observer?.disconnect();
    session.abort();
    session = new AbortController();
    metaPending.clear();
    pending.clear();
    for (const job of queue.splice(0)) job.resolve(null);
}

function ensureObserver() {
    if (observer || typeof IntersectionObserver === 'undefined') return;
    observer = new IntersectionObserver((entries) => {
        for (const en of entries) {
            if (!en.isIntersecting) continue;
            const job = watched.get(en.target);
            observer.unobserve(en.target);
            if (job) job();
        }
    }, { rootMargin: '300px' });
}

export function bindThumb(img, folder, file, onReady) {
    img.classList.add('is-loading');
    const start = async () => {
        const { signal } = session;
        if (!img.isConnected || img.closest('[hidden]')) return;
        const t = await getThumb(folder, file, img);
        if (signal.aborted || !img.isConnected || img.closest('[hidden]')) return;
        if (t) {
            img.src = t.url;
        } else {
            img.src = urlOf(folder, file);
        }
        img.classList.remove('is-loading');
        onReady?.(t);
    };
    const hit = peek(folder, file);
    if (hit) {
        img.src = hit.url;
        img.classList.remove('is-loading');
        onReady?.(hit);
        return;
    }
    ensureObserver();
    if (observer) {
        watched.set(img, start);
        observer.observe(img);
    } else {
        requestAnimationFrame(start);
    }
}
