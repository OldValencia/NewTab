import { getSettings, subscribe, updateSettings } from "../core/settings.js";
import { formatClockTime } from "../core/time-format.js";
import { getLocale, t } from "../core/i18n.js";
import { createElement } from "../core/utils.js";
import { createIcon } from "../core/icons.js";
import { CityNotFoundError, fetchForecast, findCity, findPlaceName } from "./weather-api.js";
import {
    convertSpeed, describeWeather, formatForecastAge, formatTemperature, getWeatherTimeFormat,
    groupHoursByDate, localDateAt, upcomingDays, upcomingHours
} from "./weather-conditions.js";
import { createWeatherIcon } from "./weather-icons.js";
import { showWeatherEffects } from "./weather-effects.js";

const widget = document.getElementById("weather-widget");
const summary = document.getElementById("weather-summary");
const details = document.getElementById("weather-details");
const forecast = document.getElementById("weather-forecast");
const hourlyStrip = document.getElementById("weather-hourly");
const updatedAt = document.getElementById("weather-updated-at");
const cityInput = document.getElementById("location-input");
const cityButton = document.getElementById("weather-city-btn");
const geolocationButton = document.getElementById("weather-geo-btn");
const locationStatus = document.getElementById("weather-location-status");

const CACHE_MAX_AGE_MS = 30 * 60 * 1000;
// How often an open tab checks whether the cached weather has become stale.
const STALE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const UPDATE_LABEL_INTERVAL_MS = 60 * 1000;
const GEOLOCATION_TIMEOUT_MS = 15000;
const GEOLOCATION_ERROR_KEYS = {
    1: "weather_geolocation_denied",
    2: "weather_geolocation_unavailable",
    3: "weather_geolocation_timeout"
};
const FORECAST_COLUMNS = 5;
const HOURLY_COLUMNS = 24;
// Below this chance the hourly strip does not mention precipitation, to keep it calm.
const SHOWN_PRECIPITATION_CHANCE = 20;

// Weather loads run one after another, so a slow answer for an old city can't overwrite a new one.
let loadQueue = Promise.resolve();
let locationRequest = 0;
// Avoid repeating a missing translation or a failed lookup on every refresh.
const placeNameLookups = new Set();

const sameCoordinates = (a, b) => a !== null && b !== null && a.latitude === b.latitude && a.longitude === b.longitude;

function isCacheFresh(cache, location) {
    // Caches from before the hourly forecast existed are fetched again.
    return sameCoordinates(cache, location) && cache.hourly.length > 0 && Date.now() - cache.fetchedAt < CACHE_MAX_AGE_MS;
}

function placeName(location) {
    if (!location.name) return t("weather_my_location");
    return location.country ? `${location.name}, ${location.country}` : location.name;
}

function formatSpeed(kmh, units) {
    const unitKey = units === "imperial" ? "weather_unit_mph" : "weather_unit_kmh";
    return `${Math.round(convertSpeed(kmh, units))} ${t(unitKey)}`;
}

/** A message instead of the weather (nothing chosen yet, loading, or an error). */
function showStatus(text) {
    summary.replaceChildren(
        createWeatherIcon("cloudy", { className: "weather-icon weather-summary-icon" }),
        createElement("span", { className: "weather-status", text })
    );
    details.replaceChildren();
    hourlyStrip.replaceChildren();
    forecast.replaceChildren();
    updatedAt.hidden = true;
    showWeatherEffects(widget, []);
}

function renderSummary(current, location, units) {
    const { labelKey, icon } = describeWeather(current);
    const condition = t(labelKey);
    summary.replaceChildren(
        createWeatherIcon(icon, { className: "weather-icon weather-summary-icon", label: condition }),
        createElement("span", {
            className: "weather-temperature",
            text: formatTemperature(current.temperature, units, { withUnit: true })
        }),
        createElement("span", {
            className: "weather-summary-text",
            children: [
                createElement("span", { className: "weather-place", text: placeName(location) }),
                createElement("span", { className: "weather-condition", text: condition })
            ]
        })
    );
}

function detailItem(iconName, labelKey, value) {
    return createElement("div", {
        className: "weather-detail",
        children: [
            createIcon(iconName, { className: "weather-detail-icon" }),
            createElement("span", {
                className: "weather-detail-text",
                children: [
                    createElement("span", { className: "weather-detail-label", text: t(labelKey) }),
                    createElement("span", { className: "weather-detail-value", text: value })
                ]
            })
        ]
    });
}

function renderDetails(cache, units) {
    const { current } = cache;
    const today = upcomingDays(cache.daily, cache.utcOffsetSeconds, 1)[0];
    const items = [
        current.feelsLike !== null && detailItem("thermometer", "weather_feels_like", formatTemperature(current.feelsLike, units)),
        detailItem("wind", "weather_wind", formatSpeed(current.windSpeed, units)),
        current.humidity !== null && detailItem("droplet", "weather_humidity", `${Math.round(current.humidity)}%`),
        today?.precipitationChance != null && detailItem("umbrella", "weather_precipitation", `${today.precipitationChance}%`)
    ];
    details.replaceChildren(...items.filter(Boolean));
}

function dayLabel(date, today) {
    if (date === today) return t("weather_today");
    // Noon UTC keeps the calendar date the same whatever the formatter's time zone is.
    const name = new Intl.DateTimeFormat(getLocale(), { weekday: "short", timeZone: "UTC" })
        .format(new Date(`${date}T12:00:00Z`));
    // Slavic locales give lowercase names ("ср"); next to "Today" they should start with a capital.
    return name.charAt(0).toLocaleUpperCase(getLocale()) + name.slice(1);
}

/** The bar shows where the day's low and high sit within the whole forecast period. */
function temperatureRange(day, lowest, highest) {
    const span = Math.max(highest - lowest, 1);
    const fill = createElement("span", {
        className: "weather-day-range-fill",
        style: {
            left: `${((day.min - lowest) / span) * 100}%`,
            width: `${Math.max(((day.max - day.min) / span) * 100, 6)}%`
        }
    });
    return createElement("span", { className: "weather-day-range", children: [fill] });
}

function renderForecast(cache, units) {
    const today = localDateAt(cache.utcOffsetSeconds);
    const days = upcomingDays(cache.daily, cache.utcOffsetSeconds, FORECAST_COLUMNS);
    const lowest = Math.min(...days.map(day => day.min));
    const highest = Math.max(...days.map(day => day.max));

    forecast.replaceChildren(...days.map(day => {
        const { labelKey, icon } = describeWeather({ weatherCode: day.weatherCode });
        const condition = t(labelKey);
        const chance = day.precipitationChance;
        return createElement("div", {
            className: "weather-day",
            attrs: { title: condition },
            children: [
                createElement("span", { className: "weather-day-name", text: dayLabel(day.date, today) }),
                createWeatherIcon(icon, { label: condition }),
                createElement("span", {
                    className: "weather-day-chance",
                    text: chance !== null && chance >= SHOWN_PRECIPITATION_CHANCE ? `${chance}%` : ""
                }),
                createElement("span", { className: "weather-day-min", text: formatTemperature(day.min, units) }),
                temperatureRange(day, lowest, highest),
                createElement("span", { className: "weather-day-max", text: formatTemperature(day.max, units) })
            ]
        });
    }));
}

function hourLabel(time, isFirst, format) {
    if (isFirst) return t("weather_now");
    // The time is the wall clock of the place; formatting it as UTC keeps it unchanged.
    return formatClockTime(new Date(`${time}:00Z`), { format, timeZone: "UTC" });
}

function renderHour(hour, units, format, isFirst) {
    const { labelKey, icon } = describeWeather(hour);
    const condition = t(labelKey);
    const chance = hour.precipitationChance;
    return createElement("div", {
        className: "weather-hour",
        attrs: { title: condition },
        children: [
            createElement("span", { className: "weather-hour-time", text: hourLabel(hour.time, isFirst, format) }),
            createWeatherIcon(icon, { label: condition }),
            createElement("span", { className: "weather-hour-temp", text: formatTemperature(hour.temperature, units) }),
            createElement("span", {
                className: "weather-hour-chance",
                text: chance !== null && chance >= SHOWN_PRECIPITATION_CHANCE ? `${chance}%` : ""
            })
        ]
    });
}

function renderHourly(cache, units, format) {
    const hours = upcomingHours(cache.hourly, cache.utcOffsetSeconds, HOURLY_COLUMNS);
    const dateFormatter = new Intl.DateTimeFormat(getLocale(), {
        weekday: "short", day: "numeric", month: "short", timeZone: "UTC"
    });
    const groups = [...groupHoursByDate(hours)].map(([date, dayHours]) => {
        const heading = createElement("time", {
            className: "weather-hour-date",
            attrs: { datetime: date },
            text: dateFormatter.format(new Date(`${date}T12:00:00Z`))
        });
        const row = createElement("div", {
            className: "weather-hour-row",
            children: dayHours.map(hour => renderHour(hour, units, format, hour === hours[0]))
        });
        return createElement("div", { className: "weather-hour-group", children: [heading, row] });
    });
    hourlyStrip.replaceChildren(...groups);
}

function refreshUpdateLabel() {
    if (document.hidden || widget.hidden || updatedAt.hidden) return;
    const age = formatForecastAge(Date.parse(updatedAt.dateTime), getLocale());
    updatedAt.textContent = age === null ? t("weather_updated_just_now") : t("weather_updated_ago", { age });
}

function renderUpdateTime(fetchedAt, format) {
    const date = new Date(fetchedAt);
    updatedAt.hidden = !Number.isFinite(date.getTime());
    if (updatedAt.hidden) return;

    const dateLabel = new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(date);
    const timeLabel = formatClockTime(date, { format, timeZone: "local" });
    updatedAt.dateTime = date.toISOString();
    updatedAt.title = `${dateLabel}, ${timeLabel}`;
    refreshUpdateLabel();
}

function showWeather(cache, location, units, format) {
    renderSummary(cache.current, location, units);
    renderDetails(cache, units);
    renderHourly(cache, units, format);
    renderForecast(cache, units);
    renderUpdateTime(cache.fetchedAt, format);
    showWeatherEffects(widget, describeWeather(cache.current).effects);
}

/** Draws whatever the settings hold; fetching is done separately by refreshWeather(). */
function render() {
    const settings = getSettings();
    const { weather } = settings;
    if (!weather.enabled) return;

    if (sameCoordinates(weather.cache, weather.location)) {
        showWeather(weather.cache, weather.location, weather.units, getWeatherTimeFormat(settings));
    } else {
        showStatus("—");
    }
}

function showError(error) {
    console.warn("Could not load weather:", error);
    showStatus(error instanceof CityNotFoundError ? t("weather_city_not_found") : t("weather_load_error"));
}

async function localizeLocation(location, city, locale) {
    const key = `${location.latitude},${location.longitude},${locale},${city}`;
    if (location.nameLocale === locale || placeNameLookups.has(key)) return;
    placeNameLookups.add(key);

    try {
        const { name, country } = city
            ? await findCity(city, locale, location)
            : await findPlaceName(location, locale);
        if (!name) return;
        placeNameLookups.delete(key);
        const { weather, locale: activeLocale } = getSettings();
        if (activeLocale !== locale || weather.city !== city || !sameCoordinates(weather.location, location)) return;
        await updateSettings(settings => {
            settings.weather.location = { ...weather.location, name, country, nameLocale: locale };
        });
    } catch (error) {
        console.warn("Could not find the name of the location:", error);
    }
}

async function loadWeather() {
    const { weather, locale } = getSettings();
    if (!weather.enabled) return;

    const { city } = weather;
    let location = weather.location;
    try {
        if (!location && city) {
            location = { ...await findCity(city, locale), nameLocale: locale };
            const current = getSettings().weather;
            if (current.location || current.city !== city) return;
            await updateSettings(settings => { settings.weather.location = location; });
        }
        if (!location) return;
        localizeLocation(location, city, locale);
        if (isCacheFresh(getSettings().weather.cache, location)) return;

        const result = await fetchForecast(location);
        if (!sameCoordinates(result, getSettings().weather.location)) return; // another place was chosen meanwhile
        await updateSettings(settings => { settings.weather.cache = result; });
    } catch (error) {
        // Offline or the API is down: keep showing the last known weather for this place.
        if (sameCoordinates(getSettings().weather.cache, location)) {
            console.warn("Could not refresh weather, showing the cached one:", error);
            return;
        }
        showError(error);
    }
}

/** Fetches new weather when the cached one is missing or stale. Safe to call often. */
function refreshWeather() {
    loadQueue = loadQueue.then(loadWeather);
    return loadQueue;
}

async function useCity() {
    const city = cityInput.value.trim();
    if (!city) return;

    const request = ++locationRequest;
    const { locale } = getSettings();
    geolocationButton.disabled = false;
    locationStatus.textContent = "";
    try {
        const location = { ...await findCity(city, locale), nameLocale: locale };
        if (request !== locationRequest) return;
        await updateSettings(settings => {
            settings.weather.city = city;
            settings.weather.location = location;
            settings.weather.cache = null;
        });
        await refreshWeather();
    } catch (error) {
        if (request === locationRequest) showError(error);
    }
}

function useGeolocation() {
    if (!navigator.geolocation) {
        locationStatus.textContent = t("weather_geolocation_unsupported");
        return;
    }

    const request = ++locationRequest;
    geolocationButton.disabled = true;
    locationStatus.textContent = t("weather_geolocation_pending");
    navigator.geolocation.getCurrentPosition(
        async ({ coords }) => {
            if (request !== locationRequest) return;
            geolocationButton.disabled = false;
            locationStatus.textContent = "";
            await updateSettings(settings => {
                settings.weather.city = "";
                settings.weather.location = {
                    latitude: coords.latitude,
                    longitude: coords.longitude,
                    name: "",
                    country: "",
                    nameLocale: ""
                };
                settings.weather.cache = null;
            });
            cityInput.value = "";
            await refreshWeather();
        },
        ({ code }) => {
            if (request !== locationRequest) return;
            geolocationButton.disabled = false;
            locationStatus.textContent = t(GEOLOCATION_ERROR_KEYS[code] ?? "weather_geolocation_unavailable");
        },
        { timeout: GEOLOCATION_TIMEOUT_MS }
    );
}

function renderVisibility() {
    const { weather } = getSettings();
    widget.hidden = !weather.enabled;
    cityInput.value = weather.city;
    render();
    if (weather.enabled) refreshWeather();
}

function refreshIfVisible() {
    if (document.hidden) return;
    refreshUpdateLabel();
    refreshWeather();
}

export function initWeather() {
    renderVisibility();

    subscribe(settings => settings.weather.enabled, renderVisibility);
    subscribe(settings => settings.weather.city, settings => { cityInput.value = settings.weather.city; });
    // Also covers weather fetched by another open tab and the display settings in the sidebar.
    subscribe(settings => {
        const { location, cache, units } = settings.weather;
        return [location, cache, units, getWeatherTimeFormat(settings)];
    }, render);

    cityButton.addEventListener("click", useCity);
    cityInput.addEventListener("keydown", event => {
        if (event.key === "Enter") useCity();
    });
    geolocationButton.addEventListener("click", useGeolocation);
    // A mouse wheel scrolls the hourly strip sideways.
    hourlyStrip.addEventListener("wheel", event => {
        if (event.deltaX !== 0 || event.deltaY === 0) return;
        event.preventDefault();
        hourlyStrip.scrollLeft += event.deltaY;
    }, { passive: false });

    // A new tab can stay open for days; keep the weather (and day/night) current.
    document.addEventListener("visibilitychange", refreshIfVisible);
    setInterval(refreshIfVisible, STALE_CHECK_INTERVAL_MS);
    setInterval(refreshUpdateLabel, UPDATE_LABEL_INTERVAL_MS);
}
