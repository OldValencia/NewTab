/**
 * Shows the selected background (procedural effect, uploaded image or online photo)
 * and keeps it in sync with the settings.
 */
import { getSettings, subscribe, updateSettings } from "../core/settings.js";
import { loadCustomImage, onCustomImageChange } from "../core/image-store.js";
import { loadGalleryImage, onGalleryImageChange } from "../core/gallery-images.js";
import { debounce, isValidHttpUrl, wait } from "../core/utils.js";
import { t } from "../core/i18n.js";
import { getEffect, isImageMode } from "./registry.js";
import { canLoadImage, isPhotoChangeDue, msUntilNextPhoto } from "./online-photo.js";
import { nextOnlinePhoto, onOnlinePhotoChange, readOnlinePhotoState } from "./online-photo-state.js";
import { fetchPhotoOfTheDay, localDateKey, msUntilNextDay } from "./photo-of-the-day.js";
import { cacheDailyPhoto, readDailyPhoto } from "./photo-of-the-day-cache.js";
import { getGalleryPhoto, getImageFilters } from "./gallery.js";

const layer = document.getElementById("background-layer");
const vignetteLayer = document.getElementById("vignette-layer");
const photoCredit = document.getElementById("photo-credit");

const FADE_MS = 400;
const RETRY_AFTER_ERROR_MS = 5 * 60 * 1000;
const IMAGE_FITS = {
    cover: { size: "cover", repeat: "no-repeat", position: "center" },
    contain: { size: "contain", repeat: "no-repeat", position: "center" },
    repeat: { size: "auto", repeat: "repeat", position: "top left" },
    stretch: { size: "100% 100%", repeat: "no-repeat", position: "center" },
    center: { size: "auto", repeat: "no-repeat", position: "center" }
};

let activeMode = null;
let stopActiveEffect = null;
let renderToken = 0;
let photoTimerId = null;
let imageUrl = null;
let imagePhoto = null;
let dailyObjectUrl = null;
let photoStatus = "idle";
let creditReady = true;
let onlineState = null;
const photoStatusListeners = new Set();
const imageListeners = new Set();

/** Lets the sidebar show "loading…" / errors for the online photo mode. */
export function onPhotoStatusChange(listener) {
    photoStatusListeners.add(listener);
    listener(photoStatus);
}

export function onBackgroundImageChange(listener) {
    imageListeners.add(listener);
    listener(imageUrl);
}

export function getDisplayedImage() {
    return { mode: activeMode, url: imagePhoto?.url ?? imageUrl, photo: imagePhoto };
}

function setPhotoStatus(status) {
    photoStatus = status;
    for (const listener of photoStatusListeners) listener(status);
}

function stopCurrentBackground() {
    stopActiveEffect?.();
    stopActiveEffect = null;
    clearTimeout(photoTimerId);
    photoTimerId = null;
    onlineState = null;
}

function resetLayer(opacity) {
    layer.replaceChildren();
    layer.removeAttribute("style");
    layer.style.background = "#000";
    layer.style.opacity = opacity;
    setLayerImage(null);
}

function setLayerImage(url, photo = null) {
    layer.style.backgroundImage = url ? `url(${JSON.stringify(url)})` : "";
    if (dailyObjectUrl && dailyObjectUrl !== url) {
        URL.revokeObjectURL(dailyObjectUrl);
        dailyObjectUrl = null;
    }
    if (url === imageUrl && photo === imagePhoto) return;
    imageUrl = url;
    imagePhoto = photo;
    for (const listener of imageListeners) listener(url);
}

function applyImageFilters() {
    const settings = getSettings();
    const { mode } = settings.background;
    const imageFilters = getImageFilters(settings);

    if (!isImageMode(mode)) {
        layer.style.filter = "";
        vignetteLayer.style.background = "";
        return;
    }

    const fit = IMAGE_FITS[imageFilters.fit] ?? IMAGE_FITS.cover;
    layer.style.backgroundSize = fit.size;
    layer.style.backgroundRepeat = fit.repeat;
    layer.style.backgroundPosition = fit.position;
    layer.style.filter = `blur(${imageFilters.blur}px) brightness(${imageFilters.brightness}%)`;

    const vignetteAlpha = (imageFilters.vignette / 100) * 0.8;
    vignetteLayer.style.background = vignetteAlpha > 0
        ? `radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(0,0,0,${vignetteAlpha}) 100%)`
        : "";
}

function renderPhotoCredit(photo) {
    photoCredit.replaceChildren();
    const showCredit = creditReady && (photo?.author || photo?.license);
    photoCredit.hidden = !showCredit;
    if (!showCredit) return;

    const linkAuthor = isValidHttpUrl(photo.sourceUrl);
    const authorLink = document.createElement(linkAuthor ? "a" : "span");
    authorLink.textContent = photo.author;
    if (linkAuthor) authorLink.href = photo.sourceUrl;

    photoCredit.append(`${t("background_photo_credit_prefix")} `);
    if (photo.author) photoCredit.append(authorLink);

    if (photo.license) {
        const linkLicense = isValidHttpUrl(photo.licenseUrl);
        const license = document.createElement(linkLicense ? "a" : "span");
        license.textContent = photo.license;
        if (linkLicense) license.href = photo.licenseUrl;
        if (photo.author) photoCredit.append(" · ");
        photoCredit.append(license);
    }
}

function scheduleNextPhoto() {
    clearTimeout(photoTimerId);
    if (!onlineState) return;
    const { interval } = getSettings().background.onlinePhoto;
    const delay = msUntilNextPhoto({ ...onlineState, interval });
    if (delay !== null) {
        const retryDelay = onlineState.retryAt - Date.now();
        photoTimerId = setTimeout(() => showNextOnlinePhoto(false), Math.max(delay, retryDelay));
    }
}

function showOnlineState(state) {
    if (activeMode !== "onlinePhoto" || getSettings().background.mode !== "onlinePhoto" ||
        state.query !== getSettings().background.onlinePhoto.query) return;
    if (onlineState?.query === state.query && onlineState.lastChangedAt > state.lastChangedAt) return;
    onlineState = state;
    if (state.current) showPhoto(state.current);
    setPhotoStatus(state.retryAt > Date.now() ? "error" : "idle");
    scheduleNextPhoto();
}

async function showOnlinePhoto() {
    const config = getSettings().background.onlinePhoto;
    const token = renderToken;
    const state = await readOnlinePhotoState(config);
    if (token !== renderToken) return;
    showOnlineState(state);
    if (state.retryAt > Date.now()) return;
    if (!isPhotoChangeDue({ ...state, interval: config.interval }) && await canLoadImage(state.current.url)) return;
    if (token === renderToken && onlineState === state) await showNextOnlinePhoto(false);
}

/** A click or a timer requests the next photo. The result is normally delivered to every tab. */
export async function showNextOnlinePhoto(manual = true) {
    const token = renderToken;
    const { mode, onlinePhoto: config } = getSettings().background;
    if (mode !== "onlinePhoto" || activeMode !== mode) return;
    clearTimeout(photoTimerId);
    const isCurrent = () => token === renderToken;
    setPhotoStatus("loading");
    try {
        const shown = onlineState ?? await readOnlinePhotoState(config);
        const next = await nextOnlinePhoto(config, shown, { manual, isCurrent });
        if (isCurrent()) showOnlineState(next);
    } catch (error) {
        console.warn("Could not sync the online photo:", error);
        if (isCurrent()) setPhotoStatus("error");
    }
}

function showPhoto(photo, cachedImage = null) {
    const url = cachedImage ? URL.createObjectURL(cachedImage) : photo.url;
    setLayerImage(url, photo);
    if (cachedImage) dailyObjectUrl = url;
    renderPhotoCredit(photo);
}

/** While the page stays open, the next day's photo replaces this one after midnight. */
function scheduleNextPhotoOfTheDay(delay = msUntilNextDay()) {
    clearTimeout(photoTimerId);
    photoTimerId = setTimeout(() => showPhotoOfTheDay(), delay);
}

async function showPhotoOfTheDay() {
    const token = renderToken;
    const today = localDateKey();
    const saved = getSettings().background.photoOfTheDay;

    const cached = saved.photo ? await readDailyPhoto(saved.photo.url) : null;
    if (token !== renderToken) return;
    if (saved.photo && imagePhoto?.url !== saved.photo.url) showPhoto(saved.photo, cached);
    if (saved.date === today && (cached || await canLoadImage(saved.photo.url))) {
        if (token === renderToken) scheduleNextPhotoOfTheDay();
        if (!cached) void cacheDailyPhoto(saved.photo.url).catch(() => {});
        return;
    }
    if (token !== renderToken) return;

    setPhotoStatus("loading");
    try {
        const photo = await fetchPhotoOfTheDay(today);
        const image = await cacheDailyPhoto(photo.url);
        if (!image && !await canLoadImage(photo.url)) throw new Error(`Picture of the day did not load: ${photo.url}`);
        if (token !== renderToken) return;
        showPhoto(photo, image);

        await updateSettings(settings => {
            settings.background.photoOfTheDay = { date: today, photo };
        });
        if (token !== renderToken) return;
        setPhotoStatus("idle");
        scheduleNextPhotoOfTheDay();
    } catch (error) {
        console.warn("Could not load the picture of the day:", error);
        if (token !== renderToken) return;
        // Keep yesterday's photo (if any) and try again a bit later.
        setPhotoStatus("error");
        scheduleNextPhotoOfTheDay(RETRY_AFTER_ERROR_MS);
    }
}

async function render() {
    const token = ++renderToken;
    const { background } = getSettings();
    const { mode, effects } = background;
    const isModeSwitch = activeMode !== null && activeMode !== mode;

    if (isModeSwitch && !getSettings().reduceMotion) {
        layer.style.opacity = "0";
        await wait(FADE_MS);
        if (token !== renderToken) return;
    }

    stopCurrentBackground();
    resetLayer(isModeSwitch ? "0" : "1");
    activeMode = mode;
    setPhotoStatus("idle");
    renderPhotoCredit(null);

    const effect = getEffect(mode);
    if (effect) {
        stopActiveEffect = effect.start(layer, effects[mode]);
    } else if (mode === "customImage") {
        const url = await loadCustomImage();
        if (token !== renderToken) return;
        setLayerImage(url);
    } else if (mode === "gallery") {
        const item = getGalleryPhoto(background);
        const url = item?.photo?.url ?? (item && await loadGalleryImage(item.id));
        if (token !== renderToken) return;
        setLayerImage(url ?? null, item?.photo ?? null);
        renderPhotoCredit(item?.photo);
    }

    if (token !== renderToken) return;
    applyImageFilters();
    layer.style.opacity = "1";

    if (mode === "onlinePhoto") {
        await showOnlinePhoto();
    } else if (mode === "photoOfTheDay") {
        await showPhotoOfTheDay();
    }
}

/** What requires re-rendering the background (filters are applied separately, without a restart). */
function selectRenderInputs(settings) {
    const { mode, effects, onlinePhoto } = settings.background;
    if (getEffect(mode)) return { mode, params: effects[mode], reduceMotion: settings.reduceMotion };
    if (mode === "onlinePhoto") return { mode, query: onlinePhoto.query };
    if (mode === "gallery") return { mode, id: settings.background.gallery.selectedId };
    return { mode };
}

export async function initBackground(translationsReady) {
    if (translationsReady) {
        creditReady = false;
        translationsReady.then(() => {
            creditReady = true;
            renderPhotoCredit(imagePhoto);
        });
    }
    // Subscribe first: the first render can wait for the network (online photo),
    // and changes made in the sidebar meanwhile must not be missed.
    subscribe(selectRenderInputs, () => render());
    subscribe(getImageFilters, applyImageFilters);
    onOnlinePhotoChange(showOnlineState);
    subscribe(settings => settings.background.onlinePhoto.interval, () => {
        if (getSettings().background.mode === "onlinePhoto") scheduleNextPhoto();
    });

    onCustomImageChange(() => {
        if (getSettings().background.mode === "customImage") render();
    });
    onGalleryImageChange(id => {
        const { mode, gallery } = getSettings().background;
        if (mode === "gallery" && gallery.selectedId === id) render();
    });

    window.addEventListener("resize", debounce(() => {
        if (getEffect(activeMode)?.restartOnResize) render();
    }, 300));

    await render();
}
