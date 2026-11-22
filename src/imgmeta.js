/* MistraelSL Pin Gallery · Copyright (c) 2026 MistraelSL. Проприетарная лицензия: см. LICENSE. */
/*
 * Размер картинки (ширина × высота) прямо из заголовка файла —
 * без декодирования. Понимает PNG, JPEG, WebP, GIF.
 */

const u16be = (b, o) => (b[o] << 8) | b[o + 1];
const u16le = (b, o) => b[o] | (b[o + 1] << 8);
const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));

export function imageSizeFromBytes(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b.length < 12) return null;

    // PNG: 8 байт сигнатуры, затем IHDR с шириной и высотой
    if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b.length >= 24) {
        return { type: 'png', width: u32be(b, 16), height: u32be(b, 20) };
    }

    // GIF
    if (ascii(b, 0, 3) === 'GIF') return { type: 'gif', width: u16le(b, 6), height: u16le(b, 8) };

    // WebP
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP' && b.length >= 30) {
        const kind = ascii(b, 12, 4);
        if (kind === 'VP8 ') return { type: 'webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
        if (kind === 'VP8L') {
            const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
            return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
        }
        if (kind === 'VP8X') return { type: 'webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
        return null;
    }

    // JPEG: идём по сегментам до маркера SOFn
    if (b[0] === 0xff && b[1] === 0xd8) {
        let o = 2;
        while (o + 9 < b.length) {
            if (b[o] !== 0xff) { o++; continue; }
            const marker = b[o + 1];
            if (marker === 0xff) { o++; continue; }
            if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { o += 2; continue; }
            const len = u16be(b, o + 2);
            const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
            if (isSof) return { type: 'jpeg', width: u16be(b, o + 7), height: u16be(b, o + 5) };
            if (len < 2) return null;
            o += 2 + len;
        }
    }
    return null;
}
