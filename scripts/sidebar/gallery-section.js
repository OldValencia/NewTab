import { getDisplayedImage, onBackgroundImageChange } from "../backgrounds/manager.js";
import { confirmDialog } from "../core/dialog.js";
import { loadGalleryImages, onGalleryImageChange, removeGalleryImage, saveGalleryImage } from "../core/gallery-images.js";
import { t } from "../core/i18n.js";
import { createIcon } from "../core/icons.js";
import { getSearchAppearanceOwner } from "../core/normalize.js";
import { getSettings, subscribe, updateSettings } from "../core/settings.js";
import { createElement } from "../core/utils.js";
import { getImageFilters } from "../backgrounds/gallery.js";

const details = document.getElementById("photo-gallery");
const list = document.getElementById("gallery-photos");
const empty = document.getElementById("gallery-empty");
const save = document.getElementById("save-background-photo");
const status = document.getElementById("gallery-status");
let rendering = 0;
let saving = false;

function showStatus(key) {
    status.textContent = t(key);
    status.hidden = false;
}

function renderSaveButton() {
    const { mode, gallery } = getSettings().background;
    const image = getDisplayedImage();
    save.hidden = mode !== image.mode || !image.url || (mode !== "customImage" && !["onlinePhoto", "photoOfTheDay"].includes(mode));
    const saved = Boolean(image.photo && gallery.items.some(item => item.photo?.url === image.url));
    save.disabled = saving || saved;
    save.lastChild.textContent = t(saved ? "gallery_already_saved" : "gallery_save");
}

async function saveDisplayedPhoto() {
    if (save.disabled || save.hidden) return;
    const { url, photo } = getDisplayedImage();
    saving = true;
    renderSaveButton();
    const settings = getSettings();
    const search = getSearchAppearanceOwner(settings);
    const item = {
        id: crypto.randomUUID(),
        title: photo?.author?.trim().slice(0, 100) || t("gallery_photo"),
        photo,
        filters: { ...getImageFilters(settings) },
        searchAppearance: search.searchAppearance,
        searchStyle: { ...search.searchStyle }
    };

    try {
        if (!photo) await saveGalleryImage(item.id, url);
        if (!await updateSettings(({ background: { gallery } }) => {
            gallery.items.push(item);
            gallery.selectedId ||= item.id;
        })) throw new Error("Photo collection could not be saved");
        showStatus("gallery_saved");
    } catch (error) {
        console.warn("Could not save background photo:", error);
        showStatus("gallery_save_error");
    } finally {
        saving = false;
        renderSaveButton();
    }
}

async function removePhoto(item) {
    if (!await confirmDialog(t("gallery_remove_confirm"))) return;
    try {
        const saved = await updateSettings(({ background }) => {
            const { gallery, schedule } = background;
            gallery.items = gallery.items.filter(photo => photo.id !== item.id);
            if (gallery.selectedId === item.id) gallery.selectedId = gallery.items[0]?.id ?? "";
            if (background.mode === "gallery" && !gallery.selectedId) background.mode = "stars";
            for (const slot of ["day", "night"]) {
                if (schedule[`${slot}PhotoId`] !== item.id) continue;
                schedule[`${slot}Mode`] = "stars";
                schedule[`${slot}PhotoId`] = "";
            }
        });
        if (!saved) throw new Error("Photo removal could not be saved");
        if (!item.photo) await removeGalleryImage(item.id);
    } catch (error) {
        console.warn("Could not remove background photo:", error);
        showStatus("gallery_save_error");
    }
}

function createPhotoCard(item, active, url) {
    const title = item.title || t("gallery_photo");
    const use = createElement("button", {
        className: "gallery-preview",
        attrs: { type: "button", "aria-label": t("gallery_use", { name: title }), "aria-pressed": String(active) },
        children: url ? [createElement("img", { attrs: { src: url, alt: "", loading: "lazy", referrerpolicy: "no-referrer" } })]
            : [createIcon("image")]
    });
    use.addEventListener("click", () => updateSettings(({ background }) => {
        background.gallery.selectedId = item.id;
        background.mode = "gallery";
    }));
    const name = createElement("input", {
        attrs: { type: "text", value: title, maxlength: 100, "aria-label": t("gallery_name") }
    });
    name.addEventListener("change", () => {
        const title = name.value.trim().slice(0, 100);
        updateSettings(({ background: { gallery } }) => {
            const stored = gallery.items.find(photo => photo.id === item.id);
            if (stored) stored.title = title;
        });
    });
    const remove = createElement("button", {
        className: "panel-action",
        attrs: { type: "button", "aria-label": t("gallery_remove"), title: t("gallery_remove") },
        children: [createIcon("trash")]
    });
    remove.addEventListener("click", () => removePhoto(item));

    return createElement("div", {
        className: "gallery-card",
        children: [use, createElement("div", { className: "gallery-caption", children: [name, remove] })]
    });
}

async function renderGallery() {
    const render = ++rendering;
    renderSaveButton();
    if (!details.open) {
        list.replaceChildren();
        return;
    }
    const { mode, gallery } = getSettings().background;
    empty.hidden = gallery.items.length > 0;
    try {
        const images = await loadGalleryImages(gallery.items.filter(item => !item.photo).map(item => item.id));
        if (render !== rendering) return;
        const focused = document.activeElement;
        const activeIndex = Array.from(list.children).indexOf(focused?.closest(".gallery-card"));
        const focusedPart = activeIndex >= 0 ? Array.from(list.children[activeIndex].querySelectorAll("button, input")).indexOf(focused) : -1;
        list.replaceChildren(...gallery.items.map(item => createPhotoCard(item,
            mode === "gallery" && item.id === gallery.selectedId, item.photo?.url ?? images[item.id])));
        if (focusedPart >= 0) list.children[activeIndex]?.querySelectorAll("button, input")[focusedPart]?.focus();
    } catch (error) {
        console.warn("Could not load the photo collection:", error);
        showStatus("gallery_save_error");
    }
}

export function initGallerySection() {
    details.addEventListener("toggle", renderGallery);
    save.addEventListener("click", saveDisplayedPhoto);
    subscribe(({ background: { mode, gallery } }) => [mode, gallery.selectedId, gallery.items.map(({ id, title, photo }) => [id, title, photo])], renderGallery);
    onBackgroundImageChange(renderSaveButton);
    onGalleryImageChange(() => { if (details.open) renderGallery(); });
}
