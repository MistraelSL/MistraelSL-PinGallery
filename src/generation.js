/* MistraelSL Pin Gallery · Copyright (c) 2026 MistraelSL. См. LICENSE. */

// Only display names, never a base URL, a connection preset or an entire settings object.
const providers = new Map(Object.entries({
    auto: 'AUTOMATIC1111', comfy: 'ComfyUI', vlad: 'SD.Next', sdcpp: 'stable-diffusion.cpp',
    openai: 'OpenAI', google: 'Google', openrouter: 'OpenRouter', novel: 'NovelAI',
    horde: 'AI Horde', bfl: 'Black Forest Labs', falai: 'fal.ai', huggingface: 'Hugging Face',
    drawthings: 'Draw Things', togetherai: 'Together AI', xai: 'xAI', stability: 'Stability AI',
    pollinations: 'Pollinations', aimlapi: 'AI/ML API', workersai: 'Cloudflare Workers AI',
    nanogpt: 'NanoGPT', electronhub: 'Electron Hub', zai: 'Z.ai', minimax: 'MiniMax',
    chutes: 'Chutes', extras: 'Extras', custom: 'Custom',
}));

export function safeLabel(raw, provider = false) {
    if (typeof raw !== 'string' || raw.length > 100) return '';
    const s = raw.trim();
    if (!/^[\p{L}\d][\p{L}\d._ +()/-]*$/u.test(s) || !/\p{L}/u.test(s)) return '';
    if (/(?:\d{1,3}\.){3}\d{1,3}|(?:^|[\s/])(?:localhost|https?|bearer|password|token|secret|api[ _-]?key|sk-|rk-|pk-|hf_|gh[pousr]_|AIza|AKIA)|[a-z0-9_+-]{36,}|\.\.|\/\//i.test(s)) return '';
    if (provider && providers.has(s.toLowerCase())) return providers.get(s.toLowerCase());
    if (provider && s.includes('/') && s !== 'AI/ML API') return '';
    if (s.split('/').length > 2 || s.endsWith('/') || /\.[a-z]{2,}(?:\/|$)/i.test(s.replace(/\.(?:safetensors|ckpt|gguf|onnx|pt)$/i, '')) && !['SD.Next','fal.ai','Z.ai'].includes(s)) return '';
    return /^(unknown|undefined|none|null|default|generated|auto-select)$/i.test(s) ? '' : s;
}

export function labels(value) {
    const model = safeLabel(value?.model ?? value?.model_name ?? value?.modelName ?? value?.image_model);
    const provider = safeLabel(value?.provider ?? value?.provider_name ?? value?.providerName ?? value?.image_provider, true);
    return { ...(model && { model }), ...(provider && { provider }) };
}

export function validPart(s) {
    return typeof s === 'string' && s.length > 0 && s.length <= 512 && !/^[.]+$|[\\/\x00-\x1f\x7f]|%(?:2f|5c|2e)/i.test(s);
}

export function generatedMedia(message) {
    const extra = message?.extra;
    if (!extra) return [];
    if (Array.isArray(extra.media)) {
        return extra.media.filter(m => m && (m.source === 'generated' || m.generation_type != null || m.image_model || m.model));
    }
    if (!extra.image) return [];
    // extra.model/api often identify the chat model, not the image generator.
    return [{ url: extra.image, title: extra.generationType != null ? extra.title : '',
        model: extra.image_model, provider: extra.image_provider }];
}

// Read only short, uncompressed PNG text fields in the existing thumbnail buffer.
// No extra download, no arbitrary workflows, EXIF, comments or raw metadata in the cache.
export function pngLabels(bytes) {
    if (bytes.length < 20 || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) return {};
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decode = new TextDecoder();
    const result = {};
    for (let i = 8; i + 12 <= bytes.length;) {
        const n = view.getUint32(i);
        const type = view.getUint32(i + 4);
        const start = i + 8;
        i += n + 12;
        if (i > bytes.length || type === 0x49454e44) break;
        if (type !== 0x74455874 || n > 32768) continue;
        const chunk = bytes.subarray(start, start + n);
        const split = chunk.indexOf(0);
        if (split <= 0 || split > 30) continue;
        const name = decode.decode(chunk.subarray(0, split)).toLowerCase();
        if (name === 'parameters') {
            const tail = decode.decode(chunk.subarray(split+1)).split(/\r?\n/).pop();
            const match = /^Steps:\s*\d+,.+?,\s*Model:\s*([^,\n]{1,100})(?:,|$)/i.exec(tail);
            if (match) Object.assign(result, labels({model:match[1]}));
        } else if (['model','provider','model_name','provider_name'].includes(name)) {
            Object.assign(result, labels({ [name]:decode.decode(chunk.subarray(split+1)) }));
        }
    }
    return result;
}
