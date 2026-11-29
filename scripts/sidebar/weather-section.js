import { getSettings, subscribe, updateSettings } from "../core/settings.js";
import { createDefaultSettings } from "../core/defaults.js";
import { getSingleVisibleClock } from "../core/normalize.js";
import { bindControl, syncBoundControls } from "./controls.js";

const defaults = createDefaultSettings().weather;
const inheritsClockFormat = settings => getSingleVisibleClock(settings) !== null;

export function initWeatherSection() {
    bindControl(document.getElementById("toggle-weather-widget"), {
        get: settings => settings.weather.enabled,
        set: (settings, value) => { settings.weather.enabled = value; }
    });

    bindControl(document.getElementById("weather-units"), {
        get: settings => settings.weather.units,
        set: (settings, value) => { settings.weather.units = value; },
        defaultValue: defaults.units
    });

    bindControl(document.getElementById("weather-use-12-hour"), {
        get: settings => settings.weather.use12Hour,
        set: (settings, value) => { settings.weather.use12Hour = value; },
        defaultValue: defaults.use12Hour
    });

    const hourFormatRow = document.getElementById("weather-hour-format-row");
    hourFormatRow.hidden = inheritsClockFormat(getSettings());
    subscribe(inheritsClockFormat, settings => {
        hourFormatRow.hidden = inheritsClockFormat(settings);
    });

    document.getElementById("reset-weather-settings").addEventListener("click", () => {
        updateSettings(settings => {
            settings.weather.city = "";
            settings.weather.location = null;
            settings.weather.units = defaults.units;
            settings.weather.use12Hour = defaults.use12Hour;
            settings.weather.cache = null;
        });
        syncBoundControls();
    });
}
