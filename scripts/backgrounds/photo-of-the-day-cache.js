import { canLoadImage } from "./online-photo.js";

const CACHE_NAME = "photo-of-the-day-v1";
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;

export async function readDailyPhoto(url) {
    try {
        const response = await caches.match(url, { cacheName: CACHE_NAME });
        return response ? await response.blob() : null;
    } catch {
        return null; // Storage may be unavailable, for example in a private window.
    }
}

async function downloadDailyPhoto(url) {
    const cached = await readDailyPhoto(url);
    if (cached) return cached;

    let image;
    try {
        const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(12000) });
        if (!response.ok || Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES) return null;
        image = await response.blob();
        if (!image.type.startsWith("image/") || !image.size || image.size > MAX_IMAGE_BYTES) return null;
        const objectUrl = URL.createObjectURL(image);
        try {
            if (!await canLoadImage(objectUrl)) return null;
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    } catch {
        return null; // The direct image URL can still work when the server disallows CORS.
    }

    try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(url, new Response(image));
        const otherPhotos = (await cache.keys()).filter(request => request.url !== url);
        // Retain the previous picture as well so it can bridge a slow refresh after midnight.
        await Promise.all(otherPhotos.slice(0, -1).map(request => cache.delete(request)));
    } catch {
        // A successful download is still available to this tab if the cache cannot be written.
    }
    return image;
}

export function cacheDailyPhoto(url) {
    const download = () => downloadDailyPhoto(url);
    return navigator.locks?.request(CACHE_NAME, download) ?? download();
}
