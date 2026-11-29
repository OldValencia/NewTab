const IMAGE_PREFIX = "galleryImage:";
const imageKey = id => IMAGE_PREFIX + id;
const isImage = value => typeof value === "string" && value.startsWith("data:image/");

export async function loadGalleryImage(id) {
    const images = await loadGalleryImages([id]);
    return images[id] ?? null;
}

export async function loadGalleryImages(ids) {
    if (!ids.length) return {};
    const stored = await browser.storage.local.get(ids.map(imageKey));
    return Object.fromEntries(ids.flatMap(id => isImage(stored[imageKey(id)]) ? [[id, stored[imageKey(id)]]] : []));
}

export function galleryImageEntries(ids, images) {
    return Object.fromEntries(ids.flatMap(id => isImage(images[id]) ? [[imageKey(id), images[id]]] : []));
}

export function saveGalleryImage(id, image) {
    return browser.storage.local.set(galleryImageEntries([id], { [id]: image }));
}

export function removeGalleryImage(id) {
    return browser.storage.local.remove(imageKey(id));
}

export function onGalleryImageChange(listener) {
    browser.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        for (const key of Object.keys(changes)) {
            if (key.startsWith(IMAGE_PREFIX)) listener(key.slice(IMAGE_PREFIX.length));
        }
    });
}
