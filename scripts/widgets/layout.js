import { DEFAULT_WIDGET_POSITIONS } from "../core/defaults.js";
import { createIcon } from "../core/icons.js";
import { t } from "../core/i18n.js";
import { getSettings, subscribe, updateSettings } from "../core/settings.js";
import { DEFAULT_SEARCH_APPEARANCE } from "../core/search-style.js";
import { clamp, createElement } from "../core/utils.js";
import { bindControl } from "../sidebar/controls.js";
import { initSearchStyleControls } from "../sidebar/search-style.js";
import { toggleSettingsSidebar } from "../sidebar/sidebar.js";
import { toggleBookmarksSidebar } from "./bookmarks.js";

const toolbar = document.getElementById("layout-toolbar");
const handles = document.getElementById("layout-handles");
const widgets = [
    { id: "clocks", element: document.querySelector(".time-container"), label: "layout_clocks" },
    { id: "links", element: document.getElementById("links-container"), label: "layout_links" },
    { id: "weather", element: document.getElementById("weather-widget"), label: "layout_weather" },
    { id: "search", element: document.getElementById("quick-search"), label: "search_title" }
];
const weatherSummary = document.getElementById("weather-summary");
const weatherPanel = document.getElementById("weather-panel");
const bookmarksSidebar = document.getElementById("bookmark-sidebar");
const settingsSidebar = document.getElementById("sidebar");
const EDGE_GAP = 16;
const SNAP_DISTANCE = 8;
const DEFAULT_SNAP_DISTANCE = 18;
let draft = null;
let frame = 0;

function getWidgetSize(widget) {
    return (widget.id === "weather" ? weatherSummary : widget.element).getBoundingClientRect();
}

function centerOf(rect) {
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function getDefaultCenter(widget) {
    // Measure the original CSS layout so the target follows the viewport and search placement.
    const { classList } = widget.element;
    const wasCustom = classList.contains("custom-widget-position");
    classList.remove("custom-widget-position");
    const center = centerOf(getWidgetSize(widget));
    classList.toggle("custom-widget-position", wasCustom);
    return center;
}

function availableAxis(viewportSize, widgetSize) {
    const start = Math.min(viewportSize / 2, EDGE_GAP + widgetSize / 2);
    return { start, travel: viewportSize - 2 * start };
}

function axesFor(widget) {
    const size = getWidgetSize(widget);
    return {
        size,
        horizontal: availableAxis(window.innerWidth, size.width),
        vertical: availableAxis(window.innerHeight, size.height)
    };
}

function relativePosition(value, { start, travel }, snap) {
    if (travel <= 0) return 0.5;
    if (snap && Math.abs(value - start - travel / 2) <= SNAP_DISTANCE) return 0.5;
    return clamp((value - start) / travel, 0, 1);
}

function fitWeatherBetweenPanels(element, x, summaryWidth, opensLeft) {
    const leftInset = bookmarksSidebar.classList.contains("open") ? bookmarksSidebar.offsetWidth : 0;
    const rightInset = settingsSidebar.classList.contains("open") ? settingsSidebar.offsetWidth : 0;
    const leftEdge = leftInset + EDGE_GAP;
    const rightEdge = window.innerWidth - rightInset - EDGE_GAP;
    const room = Math.max(0, rightEdge - leftEdge);
    const forecastWidth = weatherPanel.getClientRects().length
        ? parseFloat(getComputedStyle(weatherPanel).getPropertyValue("--weather-forecast-width"))
        : 0;
    const cardWidth = Math.min(room, Math.max(summaryWidth, forecastWidth) + 2);
    const anchor = opensLeft
        ? clamp(x + summaryWidth / 2, leftEdge + cardWidth, rightEdge)
        : clamp(x - summaryWidth / 2, leftEdge, rightEdge - cardWidth);

    element.classList.toggle("weather-hidden-by-panels", room === 0);
    element.style.setProperty("--widget-horizontal-room", `${room}px`);
    element.style.setProperty(opensLeft ? "--widget-right" : "--widget-left", `${opensLeft ? window.innerWidth - anchor : anchor}px`);
}

function placeWidget(widget, position) {
    const { element } = widget;
    element.classList.toggle("custom-widget-position", Boolean(position));
    if (!position || element.hidden) return;
    const { size, horizontal, vertical } = axesFor(widget);
    const x = horizontal.start + horizontal.travel * position.x;
    const y = vertical.start + vertical.travel * position.y;
    element.style.setProperty("--widget-x", `${x}px`);
    element.style.setProperty("--widget-y", `${y}px`);
    element.style.setProperty("--widget-top", `${y - size.height / 2}px`);
    element.style.setProperty("--widget-bottom", `${window.innerHeight - y - size.height / 2}px`);
    const opensUp = y > window.innerHeight / 2;
    const opensLeft = x > window.innerWidth / 2;
    element.classList.toggle("widget-opens-up", opensUp);
    element.classList.toggle("widget-opens-left", opensLeft);
    element.style.setProperty("--widget-vertical-room", `${Math.max(0, (opensUp ? y : window.innerHeight - y) + size.height / 2 - EDGE_GAP)}px`);
    if (widget.id === "weather") {
        fitWeatherBetweenPanels(element, x, size.width, opensLeft);
    } else {
        element.style.setProperty("--widget-horizontal-room", `${Math.max(0, (opensLeft ? x : window.innerWidth - x) + size.width / 2 - EDGE_GAP)}px`);
    }
}

function positionHandle(widget) {
    const rect = getWidgetSize(widget);
    const emptyLinks = widget.id === "links" && widget.element.childElementCount === 0;
    const group = widget.handleGroup;
    group.hidden = widget.element.hidden || emptyLinks || !rect.width || !rect.height;
    if (group.hidden) return;
    widget.reset.disabled = draft[widget.id] === null;
    const half = group.offsetWidth / 2;
    const x = clamp(rect.x + rect.width / 2, half, window.innerWidth - half);
    const bar = toolbar.getBoundingClientRect();
    const maxY = x + half > bar.left && x - half < bar.right ? bar.top - 22 : window.innerHeight - 20;
    group.style.left = `${x}px`;
    group.style.top = `${clamp(rect.y + rect.height / 2, 20, Math.max(20, maxY))}px`;
}

function renderLayout() {
    frame = 0;
    const positions = draft ?? getSettings().layout.positions;
    for (const widget of widgets) {
        placeWidget(widget, positions[widget.id]);
        if (draft) positionHandle(widget);
    }
    document.dispatchEvent(new Event("widget-layout"));
}

function scheduleLayout() {
    if (!frame) frame = requestAnimationFrame(renderLayout);
}

function resetWidget(widget) {
    if (!draft) return;
    draft[widget.id] = null;
    scheduleLayout();
}

function moveWidget(widget, x, y, defaultCenter = null) {
    if (!draft) return;
    if (defaultCenter && Math.hypot(x - defaultCenter.x, y - defaultCenter.y) <= DEFAULT_SNAP_DISTANCE) {
        resetWidget(widget);
        return;
    }
    const { horizontal, vertical } = axesFor(widget);
    draft[widget.id] = {
        x: relativePosition(x, horizontal, Boolean(defaultCenter)),
        y: relativePosition(y, vertical, Boolean(defaultCenter))
    };
    scheduleLayout();
}

function addHandle(widget) {
    const label = t(widget.label);
    const handle = createElement("button", {
        className: "layout-handle panel-action",
        attrs: { type: "button", "aria-keyshortcuts": "Home" },
        children: [createIcon("move"), document.createTextNode(label)]
    });
    const resetLabel = t("layout_reset_widget", { name: label });
    const reset = createElement("button", {
        className: "layout-handle-reset panel-action",
        attrs: { type: "button", title: resetLabel, "aria-label": resetLabel },
        children: [createIcon("reset")]
    });
    widget.reset = reset;
    widget.handleGroup = createElement("div", { className: "layout-handle-group", children: [handle, reset] });
    handles.append(widget.handleGroup);
    let drag;

    handle.addEventListener("pointerdown", event => {
        if (event.button !== 0 || drag || !draft) return;
        const { x, y } = centerOf(getWidgetSize(widget));
        drag = { id: event.pointerId, x: x - event.clientX, y: y - event.clientY, defaultCenter: getDefaultCenter(widget) };
        handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener("pointermove", event => {
        if (drag?.id === event.pointerId) moveWidget(widget, event.clientX + drag.x, event.clientY + drag.y, event.altKey ? null : drag.defaultCenter);
    });
    handle.addEventListener("lostpointercapture", () => { drag = null; });
    handle.addEventListener("keydown", event => {
        if (event.key === "Home") {
            event.preventDefault();
            resetWidget(widget);
            return;
        }
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction) return;
        event.preventDefault();
        const { x, y } = centerOf(getWidgetSize(widget));
        const step = event.shiftKey ? 24 : 8;
        moveWidget(widget, x + step * direction[0], y + step * direction[1]);
    });
    reset.addEventListener("click", () => {
        resetWidget(widget);
        handle.focus();
    });
}

function toggleEditor(editing) {
    document.body.classList.toggle("layout-editing", editing);
    handles.hidden = !editing;
    toolbar.hidden = !editing;
    for (const { element } of widgets) element.inert = editing;
    scheduleLayout();
}

function startEditing() {
    draft = structuredClone(getSettings().layout.positions);
    toggleSettingsSidebar(false);
    toggleBookmarksSidebar(false);
    toggleEditor(true);
    document.getElementById("cancel-layout").focus();
}

function finishEditing(save) {
    if (!draft) return;
    const positions = draft;
    draft = null;
    if (save) updateSettings(settings => { settings.layout.positions = positions; });
    toggleEditor(false);
    document.getElementById("menu-toggle").focus();
}

export function initLayout() {
    toolbar.setAttribute("aria-label", t("layout_edit"));
    for (const widget of widgets) addHandle(widget);

    bindControl(document.getElementById("search-placement"), {
        get: settings => settings.layout.searchPlacement,
        set: (settings, value) => { settings.layout.searchPlacement = value; },
        defaultValue: "off"
    });
    initSearchStyleControls(document.getElementById("search-appearance"), document.getElementById("search-style-controls"),
        settings => settings.layout, DEFAULT_SEARCH_APPEARANCE);
    bindControl(document.getElementById("search-autofocus"), {
        get: settings => settings.layout.searchAutofocus,
        set: (settings, value) => { settings.layout.searchAutofocus = value; },
        defaultValue: true
    });
    document.getElementById("edit-layout").addEventListener("click", startEditing);
    document.getElementById("save-layout").addEventListener("click", () => finishEditing(true));
    document.getElementById("cancel-layout").addEventListener("click", () => finishEditing(false));
    document.getElementById("reset-layout").addEventListener("click", () => {
        draft = { ...DEFAULT_WIDGET_POSITIONS };
        scheduleLayout();
    });
    document.addEventListener("keydown", event => {
        if (draft && event.key === "Escape" && !event.defaultPrevented) finishEditing(false);
    });

    subscribe(settings => [settings.layout.positions, settings.layout.searchPlacement], scheduleLayout);
    window.addEventListener("resize", scheduleLayout);
    const observer = new ResizeObserver(scheduleLayout);
    for (const { id, element } of widgets) observer.observe(id === "weather" ? weatherSummary : element);
    observer.observe(weatherPanel);
    const sidebarObserver = new MutationObserver(scheduleLayout);
    for (const sidebar of [bookmarksSidebar, settingsSidebar]) {
        sidebarObserver.observe(sidebar, { attributes: true, attributeFilter: ["class"] });
    }
    renderLayout();
}
