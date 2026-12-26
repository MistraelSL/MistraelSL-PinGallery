/*
 * Чистые функции расширения: ничего не знают про DOM и таверну,
 * поэтому их можно проверять обычными тестами (tests/utils.test.mjs).
 */

import { labels, validPart } from './generation.js';

export const SORTS = Object.freeze([
    { id: 'new', label: 'Сначала новые' },
    { id: 'old', label: 'Сначала старые' },
    { id: 'heavy', label: 'Сначала большие (по весу)' },
    { id: 'light', label: 'Сначала маленькие (по весу)' },
    { id: 'many', label: 'Больше всего картинок' },
    { id: 'few', label: 'Меньше всего картинок' },
    { id: 'az', label: 'По алфавиту А–Я' },
    { id: 'za', label: 'По алфавиту Я–А' },
]);

/* ---------- имена папок ---------- */

// Таверна кладёт картинки персонажа в user/images/<имя>, прогнав имя через
// пакет sanitize-filename. Повторяем его правила, чтобы найти нужную папку.
const ILLEGAL = /[\/\?<>\\:\*\|"]/g;
const CONTROL = /[\x00-\x1f\x80-\x9f]/g;
const DOTS_ONLY = /^\.+$/;
const WIN_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const WIN_TRAILING = /[\. ]+$/;

export function sanitizeFolderName(input) {
    if (typeof input !== 'string') return '';
    const clean = input
        .replace(ILLEGAL, '')
        .replace(CONTROL, '')
        .replace(DOTS_ONLY, '')
        .replace(WIN_RESERVED, '')
        .replace(WIN_TRAILING, '');
    return truncateBytes(clean, 255);
}

function truncateBytes(str, maxBytes) {
    const enc = new TextEncoder();
    let out = '';
    let used = 0;
    for (const ch of str) {
        const n = enc.encode(ch).length;
        if (used + n > maxBytes) break;
        out += ch;
        used += n;
    }
    return out;
}

/* ---------- подписи ---------- */

export function formatBytes(bytes) {
    if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
    if (bytes < 1024) return `${Math.round(bytes)} Б`;
    const units = ['КБ', 'МБ', 'ГБ', 'ТБ'];
    let value = bytes / 1024;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) {
        value /= 1024;
        i++;
    }
    const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
    return `${value.toFixed(digits).replace('.', ',')} ${units[i]}`;
}

export function formatDate(ts) {
    if (ts == null || !Number.isFinite(ts) || ts <= 0) return '—';
    const d = new Date(ts);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}.${mm}.${d.getFullYear()}`;
}

export function formatTime(ts) {
    if (ts == null || !Number.isFinite(ts) || ts <= 0) return '—';
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}

export function formatDateTime(ts) {
    const date = formatDate(ts);
    return date === '—' ? date : `${date}, ${formatTime(ts)}`;
}

/** «42 фото» — слово «фото» не склоняется. */
export function formatCount(n) {
    return `${Number(n) || 0} фото`;
}

/** Достаём время из Date.now() и из имён вида iig_2026-11-19T16-43-40-941Z.jpg. */
export function timestampFromName(file) {
    if (typeof file !== 'string') return null;
    const iso = file.match(/(?:^|\D)(20\d{2})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})(?:-(\d{3}))?Z(?:\D|$)/i);
    if (iso) {
        const parts = iso.slice(1, 7).map(Number);
        const ts = Date.UTC(parts[0], parts[1] - 1, ...parts.slice(2), Number(iso[7] || 0));
        const d = new Date(ts);
        const valid = d.getUTCFullYear() === parts[0] && d.getUTCMonth() + 1 === parts[1]
            && d.getUTCDate() === parts[2] && d.getUTCHours() === parts[3]
            && d.getUTCMinutes() === parts[4] && d.getUTCSeconds() === parts[5];
        if (valid) return ts;
    }
    const m = file.match(/(?:^|\D)(1\d{12})(?:\D|$)/);
    return m ? Number(m[1]) : null;
}

/** Ключ «папка/файл» для локального src из user/images. Внешний origin не принимаем. */
export function imageKeyFromSrc(value, base = 'http://localhost/', expectedOrigin) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
        const url = new URL(value, base);
        if (expectedOrigin && url.origin !== expectedOrigin) return null;
        const path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        const match = path.match(/^user\/images\/([^/]+)\/([^/]+)$/);
        return match && validPart(match[1]) && validPart(match[2]) ? `${match[1]}/${match[2]}` : null;
    } catch {
        return null;
    }
}

/** JSON из data-iig-instruction. Никакого HTML и лишних полей не сохраняем. */
export function parseImageInstruction(raw) {
    if (typeof raw !== 'string' || raw.length > 65536 || !raw.trim()) return null;
    try {
        let value = JSON.parse(raw);
        if (typeof value === 'string') value = JSON.parse(value);
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const text = (v) => typeof v === 'string' ? v.slice(0, 16384) : '';
        return {
            ...labels(value),
            prompt: text(value.prompt),
            style: text(value.style),
            aspectRatio: text(value.aspect_ratio),
            imageSize: text(value.image_size),
        };
    } catch {
        return null;
    }
}

/* ---------- поиск и сортировка ---------- */

const norm = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е');

export function filterEntries(entries, query) {
    const terms = norm(query).split(/\s+/).filter(Boolean);
    if (!terms.length) return entries.slice();
    return entries.filter((e) => {
        const name = norm(e.name);
        return terms.every((t) => name.includes(t));
    });
}

const collator = new Intl.Collator(['ru', 'en'], { sensitivity: 'base', numeric: true });

function byNullsLast(get, dir) {
    return (a, b) => {
        const x = get(a);
        const y = get(b);
        const xn = x == null;
        const yn = y == null;
        if (xn && yn) return 0;
        if (xn) return 1;
        if (yn) return -1;
        return dir * (x - y);
    };
}

export function sortEntries(entries, sortId) {
    const byName = (a, b) => collator.compare(a.name, b.name);
    let primary;
    switch (sortId) {
        case 'old': primary = byNullsLast((e) => (e.count ? e.lastTs : null), 1); break;
        case 'heavy': primary = byNullsLast((e) => (e.count ? e.size : null), -1); break;
        case 'light': primary = byNullsLast((e) => (e.count ? e.size : null), 1); break;
        case 'many': primary = byNullsLast((e) => (e.count ? e.count : null), -1); break;
        case 'few': primary = byNullsLast((e) => (e.count ? e.count : null), 1); break;
        case 'az': return entries.slice().sort(byName);
        case 'za': return entries.slice().sort((a, b) => byName(b, a));
        case 'new':
        default: primary = byNullsLast((e) => (e.count ? e.lastTs : null), -1);
    }
    return entries.slice().sort((a, b) => primary(a, b) || byName(a, b));
}

/* ---------- страницы ---------- */

export function paginate(total, perPage, page) {
    const per = Math.max(1, perPage | 0);
    const pages = Math.max(1, Math.ceil(total / per));
    const current = Math.min(Math.max(1, page | 0 || 1), pages);
    const start = (current - 1) * per;
    return { pages, page: current, start, end: Math.min(total, start + per) };
}

/** Сколько колонок реально влезет: на узком экране берём меньше выбранного. */
export function effectiveColumns(wanted, width) {
    const cols = Math.min(6, Math.max(2, wanted | 0 || 5));
    if (width < 560) return Math.min(cols, 2);
    if (width < 820) return Math.min(cols, 3);
    if (width < 1040) return Math.min(cols, 4);
    return cols;
}

/* ---------- персонажи ↔ папки ---------- */

/**
 * Сопоставляет персонажей с папками user/images.
 * Папка персонажа — как в самой таверне: либо назначенная в настройках
 * встроенной галереи (по аватару), либо имя персонажа. Папки без
 * персонажа тоже показываем, но только если в них что-то лежит
 * (это проверяется позже, когда известно число файлов).
 */
export function buildEntries({ characters = [], folders = [], folderMap = {} }) {
    const existing = new Map();
    for (const f of folders) existing.set(String(f).toLowerCase(), f);

    const byKey = new Map();
    const add = (entry) => {
        const prev = byKey.get(entry.key);
        if (prev) {
            // два персонажа с одним именем делят одну папку
            prev.alsoNamed.push(entry.name);
            if (!prev.avatar && entry.avatar) prev.avatar = entry.avatar;
            if (entry.avatar && !prev.avatars.includes(entry.avatar)) prev.avatars.push(entry.avatar);
            return;
        }
        byKey.set(entry.key, entry);
    };

    for (const ch of characters) {
        if (!ch || typeof ch.name !== 'string' || !ch.name.trim()) continue;
        const raw = (folderMap && folderMap[ch.avatar]) || ch.name;
        const wanted = sanitizeFolderName(String(raw));
        if (!wanted) continue;
        const actual = existing.get(wanted.toLowerCase());
        add({
            key: wanted.toLowerCase(),
            folder: actual ?? wanted,
            exists: actual !== undefined,
            name: ch.name,
            avatar: ch.avatar || '',
            avatars: ch.avatar ? [ch.avatar] : [],
            orphan: false,
            alsoNamed: [],
        });
    }

    for (const f of folders) {
        const key = String(f).toLowerCase();
        if (byKey.has(key)) continue;
        byKey.set(key, {
            key,
            folder: f,
            exists: true,
            name: String(f),
            avatar: '',
            avatars: [],
            orphan: true,
            alsoNamed: [],
        });
    }

    return [...byKey.values()];
}

/** Текущий персонаж → его пин, включая тёзок и назначенную вручную папку. */
export function findEntryForCharacter(entries, character, folderMap = {}) {
    if (!character || typeof character.name !== 'string') return null;
    if (character.avatar) {
        const byAvatar = entries.find((e) => e.avatars?.includes(character.avatar) || e.avatar === character.avatar);
        if (byAvatar) return byAvatar;
    }
    const raw = (character.avatar && folderMap?.[character.avatar]) || character.name;
    const key = sanitizeFolderName(String(raw)).toLowerCase();
    return key ? entries.find((e) => e.key === key) || null : null;
}
/** Masonry: первая строка слева направо, далее — в самую короткую колонку. */
export function masonryLayout(heights, { columns = 3, columnWidth = 280, gap = 12 } = {}) {
    const count = Math.max(1, Math.floor(Number(columns) || 1));
    const width = Math.max(1, Number(columnWidth) || 1);
    const spacing = Math.max(0, Number(gap) || 0);
    const ends = Array(count).fill(0);
    const positions = Array.from(heights, (rawHeight) => {
        const height = Math.max(1, Math.round(Number(rawHeight) || 1));
        const column = ends.indexOf(Math.min(...ends));
        const position = {
            column,
            x: Math.round(column * (width + spacing)),
            y: Math.round(ends[column]),
            height,
        };
        ends[column] += height + spacing;
        return position;
    });
    return { positions, height: positions.length ? Math.max(0, Math.round(Math.max(...ends) - spacing)) : 0 };
}


/** Границы выдвижной панели: сохраняемая ширина + безопасный предел экрана. */
export function settingsWidthBounds(viewportWidth) {
    const raw = Number(viewportWidth);
    const viewport = Number.isFinite(raw) && raw > 0 ? raw : 1024;
    const max = Math.min(760, Math.max(240, Math.floor(viewport * .92)));
    return { min: Math.min(300, max), max };
}

export function clampSettingsWidth(value, viewportWidth, fallback = 340) {
    const { min, max } = settingsWidthBounds(viewportWidth);
    const n = Math.round(Number(value));
    const wanted = Number.isFinite(n) ? n : Math.min(max, Math.max(min, fallback));
    return Math.min(max, Math.max(min, wanted));
}


/** Виртуальная корзина: только метаданные, без операций с файлами. */
export function normalizeTrashEntries(items) {
    if (!Array.isArray(items)) return [];
    const rows = [];
    for (const item of items) {
        const path = typeof item === 'string' ? item : item?.path;
        if (typeof path !== 'string' || !path.includes('/')) continue;
        rows.push({ path, date: Number(item?.date) || 0 });
    }
    return rows;
}

export function filterTrashedFiles(folder, files, items) {
    const hidden = new Set(normalizeTrashEntries(items).map((row) => row.path));
    return files.filter((file) => !hidden.has(`${folder}/${file}`));
}
