/** The gallery uses a separate appearance preset for each saved photo. */
export function getGalleryPhoto({ gallery }, id = gallery.selectedId) {
    return gallery.items.find(item => item.id === id);
}

export function getImageFilters({ background }) {
    return (background.mode === "gallery" ? getGalleryPhoto(background)?.filters : null) ?? background.imageFilters;
}

export function isGalleryId(value) {
    return typeof value === "string" && /^[a-z0-9-]{1,64}$/.test(value);
}
