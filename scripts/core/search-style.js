import { isHexColor } from "./color.js";
import { clamp } from "./utils.js";

export const DEFAULT_SEARCH_APPEARANCE = "glass";
const BASE = {
    width: 410, height: 39, radius: 13, opacity: 47, focusOpacity: 70, blur: 14, saturation: 125,
    fill: "#181c23", ink: "#ffffff", placeholder: "#eef0f4", frame: "#ffffff", border: 26, focus: "#ffffff", focusBorder: 64,
    popover: "#1d2229", popoverRadius: 12, highlight: 14,
    shadow: "0 2px 10px rgb(0 0 0 / 14%)", textShadow: "0 1px 3px rgb(0 0 0 / 75%)"
};

const PRESETS = {
    glass: {},
    line: {
        width: 340, height: 36, radius: 5, opacity: 38, focusOpacity: 69, blur: 3, saturation: 100,
        fill: "#12161e", border: 61, focusBorder: 100, shadow: "none", underline: true
    },
    pearl: {
        width: 380, height: 40, radius: 40, opacity: 81, focusOpacity: 96, fill: "#fbfaf6", ink: "#252934",
        placeholder: "#424957", border: 62, focus: "#394d63", focusBorder: 100, popover: "#fdfcf7", popoverRadius: 18, textShadow: "none"
    },
    graphite: {
        width: 365, height: 36, radius: 7, opacity: 84, focusOpacity: 100, fill: "#1a1b1e", border: 17,
        popover: "#222328", popoverRadius: 8, placeholder: "#d2d4d9", shadow: "none", textShadow: "none"
    },
    amber: {
        width: 395, height: 40, radius: 11, opacity: 60, focusOpacity: 89, blur: 12, saturation: 120,
        fill: "#442819", ink: "#fff5e8", placeholder: "#f6ddc4", frame: "#ffca8f", border: 47,
        focus: "#ffce92", focusBorder: 100, popover: "#362219", highlight: 18
    },
    ocean: {
        width: 420, height: 42, radius: 17, opacity: 69, blur: 16, fill: "#102c46", ink: "#ecfaff",
        placeholder: "#d1ebff", frame: "#87c4f3", border: 34, focus: "#b0e2ff", popover: "#112a40"
    },
    sage: {
        width: 390, height: 40, radius: 21, opacity: 84, focusOpacity: 96, blur: 11, fill: "#cdd9c4",
        ink: "#202b22", placeholder: "#344539", frame: "#ebf3e9", border: 49, focus: "#344539", popover: "#dee6d8", textShadow: "none"
    },
    lavender: {
        width: 405, height: 42, radius: 16, opacity: 83, focusOpacity: 97, blur: 13, fill: "#dfd5f1",
        ink: "#292347", placeholder: "#48375e", frame: "#f4eaff", border: 57, focus: "#53417c", popover: "#eae1f5", textShadow: "none"
    },
    rosewood: {
        width: 370, height: 40, radius: 14, opacity: 73, focusOpacity: 90, blur: 10, fill: "#4c2338",
        ink: "#fff2f7", placeholder: "#f4cbdf", frame: "#dca0be", border: 42, focus: "#f8bcd8", popover: "#452237"
    },
    sand: {
        width: 380, height: 40, radius: 8, opacity: 88, focusOpacity: 98, blur: 8, fill: "#e9d6b3",
        ink: "#382f22", placeholder: "#54442d", frame: "#8c7351", border: 44, focus: "#6b5034", popover: "#eee0c4", textShadow: "none"
    },
    midnight: {
        width: 415, height: 42, radius: 40, opacity: 82, focusOpacity: 95, blur: 18, fill: "#171735",
        ink: "#f0efff", placeholder: "#d5d1fa", frame: "#a39cfc", border: 31, focus: "#c6c2ff", popover: "#211f40"
    },
    ice: {
        width: 430, height: 43, radius: 6, opacity: 83, focusOpacity: 97, blur: 17, fill: "#e0f1fc",
        ink: "#1e344b", placeholder: "#3c546d", frame: "#9cc5e1", border: 49, focus: "#365c82", popover: "#ebf6fc", textShadow: "none"
    }
};

export const SEARCH_APPEARANCES = Object.keys(PRESETS);
export const SEARCH_STYLE_CONTROLS = {
    width: { min: 220, max: 640, unit: "px" },
    height: { min: 32, max: 64, unit: "px" },
    radius: { min: 0, max: 40, unit: "px" },
    opacity: { min: 0, max: 100, unit: "%" },
    blur: { min: 0, max: 30, unit: "px" },
    border: { min: 0, max: 100, unit: "%" },
    fill: { type: "color" },
    ink: { type: "color" }
};

export function normalizeSearchStyle(raw) {
    const style = {};
    for (const [key, control] of Object.entries(SEARCH_STYLE_CONTROLS)) {
        const value = raw?.[key];
        if (control.type === "color" && isHexColor(value)) style[key] = value.toLowerCase();
        if (control.type !== "color" && Number.isFinite(value)) style[key] = clamp(Math.round(value), control.min, control.max);
    }
    return style;
}

export function resolveSearchStyle(appearance, overrides) {
    const base = { ...BASE, ...PRESETS[appearance] };
    const style = { ...base, ...overrides, appearance };
    style.edgeWidth = overrides.width ?? Math.min(360, style.width);
    style.fieldRadius = style.underline && overrides.radius === undefined ? "5px 5px 0 0" : `${style.radius}px`;
    if (overrides.opacity !== undefined) style.focusOpacity = Math.min(100, style.opacity + 18);
    if (overrides.border !== undefined) style.focusBorder = style.border;
    if (overrides.radius !== undefined) style.popoverRadius = Math.min(style.radius, 24);
    if (overrides.fill) style.popover = style.fill;
    if (overrides.ink) {
        style.placeholder = style.ink;
        style.textShadow = "none";
    }
    return style;
}
