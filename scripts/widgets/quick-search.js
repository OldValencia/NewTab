import { t } from "../core/i18n.js";
import { getSearchStyle } from "../core/normalize.js";
import { getSettings, subscribe } from "../core/settings.js";
import { createElement, debounce, isValidHttpUrl } from "../core/utils.js";
import { getOpenableLinks } from "./links.js";
import { applySearchStyle } from "./search-style.js";

const widget = document.getElementById("quick-search");
const toggle = document.getElementById("quick-search-toggle");
const field = document.getElementById("quick-search-field");
const input = document.getElementById("quick-search-input");
const list = document.getElementById("quick-search-results");
const status = document.getElementById("quick-search-status");
const RESULT_LIMIT = 8;
let requestId = 0;
let activeIndex = -1;
let buttonOpen = false;

function renderPlacement() {
    const placement = getSettings().layout.searchPlacement;
    widget.dataset.placement = placement;
    widget.hidden = placement === "off";
    toggle.hidden = placement !== "button";
    toggle.setAttribute("aria-expanded", String(!toggle.hidden && buttonOpen));
    field.hidden = widget.hidden || (!toggle.hidden && !buttonOpen);
}

function setActive(index) {
    list.children[activeIndex]?.setAttribute("aria-selected", "false");
    activeIndex = index;
    const result = list.children[index];
    if (!result) {
        input.removeAttribute("aria-activedescendant");
        return;
    }
    result.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", result.id);
    result.scrollIntoView({ block: "nearest" });
}

function clearResults() {
    requestId++;
    list.hidden = true;
    list.replaceChildren();
    status.hidden = true;
    input.setAttribute("aria-expanded", "false");
    setActive(-1);
}

function closeSearch({ restoreFocus = false } = {}) {
    clearResults();
    input.value = "";
    buttonOpen = false;
    renderPlacement();
    if (restoreFocus) (toggle.hidden ? input : toggle).focus({ preventScroll: true });
}

function focusQuickSearch() {
    if (widget.hidden || widget.inert) return false;
    buttonOpen = true;
    renderPlacement();
    input.focus({ preventScroll: true });
    return true;
}

function renderResults(results) {
    const options = results.map(({ title, url, newTab }, index) => createElement("a", {
        attrs: {
            id: `quick-search-result-${index}`, role: "option", "aria-selected": "false",
            href: url, target: newTab ? "_blank" : undefined, rel: "noopener", tabindex: -1
        },
        children: [createElement("span", { text: title || url }), createElement("small", { text: url })]
    }));
    list.replaceChildren(...options);
    list.hidden = options.length === 0;
    status.hidden = options.length > 0;
    status.textContent = t("search_no_results");
    input.setAttribute("aria-expanded", String(!list.hidden));
    setActive(options.length ? 0 : -1);
}

async function search() {
    const query = input.value.trim();
    if (!query || document.activeElement !== input || widget.inert) return;
    const token = ++requestId;
    const terms = query.toLowerCase().split(/\s+/);
    const settings = getSettings();
    const links = getOpenableLinks(settings)
        .filter(link => {
            const searchable = `${link.label} ${link.url}`.toLowerCase();
            return terms.every(term => searchable.includes(term));
        })
        .map(link => ({ title: link.label, url: link.url, newTab: settings.links.openInNewTab }));
    const bookmarks = await browser.bookmarks.search(query).catch(() => []);
    if (token !== requestId || query !== input.value.trim()) return;
    const results = new Map(links.map(link => [link.url, link]));
    for (const bookmark of bookmarks) {
        if (isValidHttpUrl(bookmark.url) && !results.has(bookmark.url)) {
            results.set(bookmark.url, { ...bookmark, newTab: settings.bookmarks.openInNewTab });
        }
    }
    renderResults([...results.values()].slice(0, RESULT_LIMIT));
}

export function initQuickSearch() {
    const searchSoon = debounce(search, 90);
    input.setAttribute("aria-label", t("search_title"));
    toggle.setAttribute("aria-label", t("search_title"));
    list.setAttribute("aria-label", t("search_title"));
    applySearchStyle(widget, getSearchStyle(getSettings()));
    subscribe(getSearchStyle, settings => applySearchStyle(widget, getSearchStyle(settings)));
    renderPlacement();
    subscribe(settings => settings.layout.searchPlacement, () => closeSearch());
    toggle.addEventListener("click", () => buttonOpen ? closeSearch({ restoreFocus: true }) : focusQuickSearch());
    input.addEventListener("input", () => {
        clearResults();
        if (input.value.trim()) searchSoon();
    });
    input.addEventListener("keydown", event => {
        if (event.isComposing || event.defaultPrevented) return;
        const count = list.childElementCount;
        if (event.key === "Escape") {
            event.preventDefault();
            closeSearch({ restoreFocus: true });
        } else if (count && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((activeIndex + step + count) % count);
        } else if (count && event.key === "Enter") {
            event.preventDefault();
            list.children[activeIndex]?.click();
        }
    });
    list.addEventListener("mousedown", event => {
        if (event.button === 0) event.preventDefault();
    });
    list.addEventListener("click", event => {
        if (event.target.closest("a")) setTimeout(() => closeSearch(), 0);
    });
    widget.addEventListener("focusout", event => {
        if (!widget.contains(event.relatedTarget)) closeSearch();
    });

    if (!widget.hidden && toggle.hidden && getSettings().layout.searchAutofocus) focusQuickSearch();
}
