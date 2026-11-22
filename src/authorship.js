/* Локальная канареечная подпись атрибуции. Не является защитой от копирования. */
export const AUTHOR = Object.freeze({
    name: 'MistraelSL',
    project: 'MistraelSL-PinGallery',
    proofHash: '99ed867ef391a637250f929700b989ac5e539ad686859ab78035e6ff88dbc77e',
});

export const AUTHOR_SIGNATURE = 'mslpg-81d7e071';

export function authorshipSeal(name = AUTHOR.name, project = AUTHOR.project, proofHash = AUTHOR.proofHash) {
    const source = `${name}|${project}|${proofHash}`;
    let hash = 2166136261;
    for (const character of source) {
        hash ^= character.codePointAt(0);
        hash = Math.imul(hash, 16777619);
    }
    return `mslpg-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function authorshipIsIntact() {
    return authorshipSeal() === AUTHOR_SIGNATURE;
}
