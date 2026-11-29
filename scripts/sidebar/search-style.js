import { createIcon } from "../core/icons.js";
import { t } from "../core/i18n.js";
import { getSearchStyle } from "../core/normalize.js";
import { SEARCH_APPEARANCES, SEARCH_STYLE_CONTROLS } from "../core/search-style.js";
import { getSettings, subscribe, updateSettings } from "../core/settings.js";
import { createElement } from "../core/utils.js";
import { applySearchStyle } from "../widgets/search-style.js";
import { bindControl } from "./controls.js";

export function initSearchStyleControls(select, panel, getOwner, defaultPreset) {
    select.append(...SEARCH_APPEARANCES.map(value => createElement("option", {
        text: t(`search_style_${value}`), attrs: { value }
    })));
    bindControl(select, {
        get: settings => getOwner(settings).searchAppearance,
        set: (settings, value) => { getOwner(settings).searchAppearance = value; },
        defaultValue: defaultPreset
    });

    const sample = createElement("div", {
        className: "quick-search-style-preview quick-search-skin",
        attrs: { "aria-hidden": "true" },
        children: [createElement("div", {
            className: "quick-search-input",
            children: [createElement("div", {
                className: "quick-search-prompt",
                children: [createIcon("search"), createElement("span", { text: t("search_placeholder") })]
            })]
        })]
    });
    panel.append(sample);

    const fields = Object.entries(SEARCH_STYLE_CONTROLS).map(([key, { type = "range", min, max, unit }]) => {
        const input = createElement("input", { attrs: { type, min, max }, dataset: { searchStyle: key } });
        const label = createElement("label", { text: t(`search_style_control_${key}`), className: "search-style-field" });
        const output = unit ? createElement("span", { className: "search-style-value", attrs: { "aria-hidden": "true" } }) : null;
        label.append(...(output ? [output, input] : [input]));
        panel.append(label);
        input.addEventListener("input", () => updateSettings(settings => {
            getOwner(settings).searchStyle[key] = unit ? input.valueAsNumber : input.value;
        }));
        input.addEventListener("contextmenu", event => {
            event.preventDefault();
            updateSettings(settings => { delete getOwner(settings).searchStyle[key]; });
        });
        return { key, input, output, unit };
    });

    const reset = createElement("button", {
        className: "sidebar-wide-button", attrs: { type: "button" },
        children: [createIcon("reset"), document.createTextNode(t("search_style_reset"))]
    });
    reset.addEventListener("click", () => updateSettings(settings => { getOwner(settings).searchStyle = {}; }));
    panel.append(reset);

    const selection = settings => {
        const owner = getOwner(settings);
        return [owner.searchAppearance, Object.keys(owner.searchStyle).length, getSearchStyle(settings, owner)];
    };
    const render = settings => {
        const [preset, overrideCount, style] = selection(settings);
        select.value = preset;
        applySearchStyle(sample, style);
        reset.disabled = overrideCount === 0;
        for (const { key, input, output, unit } of fields) {
            input.value = style[key];
            if (output) output.textContent = `${style[key]} ${unit}`;
        }
    };
    render(getSettings());
    subscribe(selection, render);
}
