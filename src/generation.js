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
    // Checkpoint selectors often append a short hash to the display name.
    const s = raw.trim().replace(/\s+\[[a-f\d]{6,16}\]$/i,'');
    if (!/^[\p{L}\d][\p{L}\d._ +()/-]*$/u.test(s) || !/\p{L}/u.test(s)) return '';
    if (/(?:\d{1,3}\.){3}\d{1,3}|(?:^|[\s/])(?:localhost|https?|bearer|password|token|secret|api[ _-]?key|sk-|rk-|pk-|hf_|gh[pousr]_|AIza|AKIA)|[a-z0-9_+-]{36,}|\.\.|\/\//i.test(s)) return '';
    if (provider && providers.has(s.toLowerCase())) return providers.get(s.toLowerCase());
    if (provider && s.includes('/') && s !== 'AI/ML API') return '';
    if (s.split('/').length > (provider ? 2 : 4) || s.endsWith('/') || /\.[a-z]{2,}(?:\/|$)/i.test(s.replace(/\.(?:safetensors|ckpt|gguf|onnx|pt)$/i, '')) && !['SD.Next','fal.ai','Z.ai'].includes(s)) return '';
    return /^(unknown|undefined|none|null|default|generated|auto-select)$/i.test(s) ? '' : s;
}

export function labels(value) {
    const first = (fields, provider = false) => {
        for (const field of fields) {
            const name = safeLabel(value?.[field], provider);
            if (name) return name;
        }
        return '';
    };
    const model = first(['image_model','imageModel','model','model_name','modelName','model_id','modelId','sd_model','checkpoint','ckpt_name']);
    const provider = first(['image_provider','imageProvider','provider','provider_name','providerName','sd_source'], true);
    return { ...(model && { model }), ...(provider && { provider }) };
}

export function validPart(s) {
    return typeof s === 'string' && s.length > 0 && s.length <= 512 && !/^[.]+$|[\\/\x00-\x1f\x7f]|%(?:2f|5c|2e)/i.test(s);
}

export function generatedMedia(message) {
    const extra = message?.extra;
    if (!extra) return [];
    const images = Array.isArray(extra.media) ? extra.media.filter(m =>
        m && (m.type == null || m.type === 'image') && typeof m.url === 'string') : [];
    // The top-level model and API identify text generation. Only image-specific fields are allowed here.
    const legacy = labels({image_model:extra.image_model, imageModel:extra.imageModel,
        sd_model:extra.sd_model, image_provider:extra.image_provider, imageProvider:extra.imageProvider,
        sd_source:extra.sd_source});
    if (images.length) return images.map(m => {
        const direct = labels(m);
        const nested = labels(m.generation);
        const meta = labels(m.metadata);
        return {url:m.url, title:m.title, source:m.source, generation_type:m.generation_type ?? m.generationType,
            ...(images.length === 1 ? legacy : {}), ...meta, ...nested, ...direct};
    });
    if (!extra.image) return [];
    const type = extra.generationType ?? extra.generation_type;
    return [{url:extra.image, title:type != null ? extra.title : '', source:type != null ? 'generated' : '',
        generation_type:type, ...legacy}];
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
        if (![0x74455874,0x69545874].includes(type) || n > 32768) continue;
        const chunk = bytes.subarray(start, start + n);
        const split = chunk.indexOf(0);
        if (split <= 0 || split > 30) continue;
        const name = decode.decode(chunk.subarray(0, split)).toLowerCase();
        let offset = split + 1;
        if (type === 0x69545874) {
            if (chunk[offset] !== 0 || chunk[offset+1] !== 0) continue;
            const lang = chunk.indexOf(0,offset+2);
            const translated = lang < 0 ? -1 : chunk.indexOf(0,lang+1);
            if (translated < 0) continue;
            offset = translated+1;
        }
        if (name === 'parameters') {
            const tail = decode.decode(chunk.subarray(offset)).trimEnd().split(/\r?\n/).pop();
            const match = /^Steps:\s*\d+,.+?,\s*Model:\s*([^,\n]{1,100})(?:,|$)/i.exec(tail);
            if (match) Object.assign(result, labels({model:match[1]}));
        } else if (['model','provider','model_name','provider_name','model_id','image_model','image_provider','checkpoint','ckpt_name'].includes(name)) {
            Object.assign(result, labels({ [name]:decode.decode(chunk.subarray(offset)) }));
        }
    }
    return result;
}
