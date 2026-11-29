import { getActiveTheme, getSettings, subscribe } from "../core/settings.js";
import { adjustColor, colorLuminance } from "../core/color.js";
import { createElement, isValidHttpUrl } from "../core/utils.js";
import { onBackgroundImageChange } from "../backgrounds/manager.js";
import { createPhotoPreview, loadPhotoForSampling, samplePhotoPreview } from "../backgrounds/photo-preview.js";
import { isImageMode } from "../backgrounds/registry.js";
import { getImageFilters } from "../backgrounds/gallery.js";
import { createFavicon } from "./favicon.js";

const linksContainer = document.getElementById("links-container");
const PHOTO_HOVER_SHIFT = 0.08;
const MIN_LINK_COLUMN_WIDTH = 112;
let photo = null;
let photoLoad = 0;
let appearanceFrame = 0;

/** Links that can actually be opened, in display order (also used by the 1–9 hotkeys). */
export function getOpenableLinks(settings = getSettings()) {
    return settings.links.items.filter(link => isValidHttpUrl(link.url));
}

function createLinkElement(link, settings) {
    const anchor = createElement("a", {
        className: "link",
        attrs: { href: link.url, target: settings.links.openInNewTab ? "_blank" : undefined }
    });
    anchor.classList.toggle("underline", settings.links.underlineOnHover);
    const icon = createFavicon({
        url: link.url,
        label: link.label,
        cachedIcon: link.icon,
        useGoogleIcons: settings.links.useGoogleIcons
    });
    anchor.append(icon, createElement("span", { text: link.label, attrs: { title: link.label } }));
    return anchor;
}

function setLinkEdge(link, state, color, samples) {
    const luminance = colorLuminance(color);
    const ratios = samples.map(background =>
        (Math.max(luminance, background) + 0.05) / (Math.min(luminance, background) + 0.05));
    ratios.sort((a, b) => a - b);
    // Use the lower end of the contrast range without letting isolated pixels drive the shadow.
    const ratio = ratios[Math.floor(ratios.length * 0.15)];
    const strength = ratio === undefined ? 0.6 : Math.max(0, (4.5 - ratio) / 3.5);
    const channel = luminance >= 0.18 ? 0 : 255;
    const rgb = `${channel},${channel},${channel}`;
    link.style.setProperty(`--link${state}-outline`, `rgba(${rgb},${(0.7 * strength).toFixed(3)})`);
    link.style.setProperty(`--link${state}-shadow`, `rgba(${rgb},${(0.24 * strength).toFixed(3)})`);
}

function updatePhotoAppearance() {
    appearanceFrame = 0;
    const settings = getSettings();
    const { mode } = settings.background;
    if (!isImageMode(mode) || linksContainer.hidden || !linksContainer.childElementCount) return;

    const base = getActiveTheme(settings).linksColor;
    const preview = createPhotoPreview(photo, getImageFilters(settings), window.innerWidth, window.innerHeight);
    const labels = Array.from(linksContainer.children, link => ({
        link,
        samples: samplePhotoPreview(preview, link.lastElementChild.getBoundingClientRect())
    }));
    const samples = labels.flatMap(label => label.samples);
    const isBright = samples.length
        ? samples.reduce((sum, value) => sum + value, 0) >= 0.3 * samples.length
        : colorLuminance(base) >= 0.18;
    const shaded = adjustColor(base, -PHOTO_HOVER_SHIFT);
    const normal = isBright ? base : shaded;
    const hover = isBright ? shaded : adjustColor(base, PHOTO_HOVER_SHIFT);
    linksContainer.style.setProperty("--link-color", normal);
    linksContainer.style.setProperty("--link-hover-color", hover);
    for (const label of labels) {
        setLinkEdge(label.link, "", normal, label.samples);
        setLinkEdge(label.link, "-hover", hover, label.samples);
    }
}

function schedulePhotoAppearance() {
    if (!appearanceFrame) appearanceFrame = requestAnimationFrame(updatePhotoAppearance);
}

async function updateBackgroundImage(url) {
    const load = ++photoLoad;
    photo = null;
    schedulePhotoAppearance();
    if (!url) return;

    const image = await loadPhotoForSampling(url);
    if (load !== photoLoad) return;
    photo = image;
    schedulePhotoAppearance();
}

export function renderLinks() {
    const settings = getSettings();
    const { links } = settings;
    const linksColor = getActiveTheme(settings).linksColor;
    const photoBackground = isImageMode(settings.background.mode);

    linksContainer.hidden = !links.visible;
    linksContainer.classList.toggle("photo-background", photoBackground);
    linksContainer.style.setProperty("--link-color", photoBackground ? linksColor : adjustColor(linksColor, -0.2));
    linksContainer.style.setProperty("--link-hover-color", photoBackground ? linksColor : adjustColor(linksColor, 0.3));
    linksContainer.replaceChildren(...getOpenableLinks(settings).map(link => createLinkElement(link, settings)));
    resizeLinkGrid();
    schedulePhotoAppearance();
}

function resizeLinkGrid() {
    const gap = parseFloat(getComputedStyle(linksContainer).columnGap);
    const available = document.documentElement.clientWidth - 40;
    const fitted = Math.max(1, Math.floor((available + gap) / (MIN_LINK_COLUMN_WIDTH + gap)));
    const columns = Math.min(getSettings().links.columns, linksContainer.childElementCount || 1, fitted);
    linksContainer.style.setProperty("--visible-link-columns", columns);
}

export function initLinks() {
    renderLinks();
    subscribe(settings => [settings.links, isImageMode(settings.background.mode), getActiveTheme(settings).linksColor], renderLinks);
    subscribe(getImageFilters, schedulePhotoAppearance);
    onBackgroundImageChange(updateBackgroundImage);
    window.addEventListener("resize", () => {
        resizeLinkGrid();
        schedulePhotoAppearance();
    });
    linksContainer.addEventListener("scroll", schedulePhotoAppearance, { passive: true });
    document.addEventListener("widget-layout", schedulePhotoAppearance);
    new ResizeObserver(schedulePhotoAppearance).observe(linksContainer);
}
