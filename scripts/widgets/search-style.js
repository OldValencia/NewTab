import { hexToRgba } from "../core/color.js";

export function applySearchStyle(element, style) {
    const surface = hexToRgba(style.fill, style.opacity / 100);
    const palette = {
        width: `${style.width}px`,
        "edge-width": `${style.edgeWidth}px`,
        height: `${style.height}px`,
        radius: style.fieldRadius,
        "popover-radius": `${style.popoverRadius}px`,
        surface: style.underline ? `linear-gradient(0deg, ${surface}, ${hexToRgba(style.fill, style.opacity / 280)})` : surface,
        "active-surface": hexToRgba(style.fill, style.focusOpacity / 100),
        popover: hexToRgba(style.popover, 0.96),
        border: hexToRgba(style.frame, style.border / 100),
        focus: hexToRgba(style.focus, style.focusBorder / 100),
        ink: style.ink,
        placeholder: style.placeholder,
        highlight: hexToRgba(style.ink, style.highlight / 100),
        shadow: style.shadow,
        "text-shadow": style.textShadow,
        filter: style.blur === 0 ? "none" : `blur(${style.blur}px) saturate(${style.saturation}%)`
    };
    element.dataset.appearance = style.appearance;
    for (const [name, value] of Object.entries(palette)) element.style.setProperty(`--search-${name}`, value);
}
