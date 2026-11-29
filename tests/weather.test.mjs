// Run with: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
    KNOWN_WEATHER_CODES,
    convertSpeed,
    describeWeather,
    formatForecastAge,
    formatTemperature,
    getWeatherTimeFormat,
    groupHoursByDate,
    localDateAt,
    upcomingDays,
    upcomingHours
} from "../scripts/widgets/weather-conditions.js";
import { CityNotFoundError, findCity, localHourAt, placeFromNominatim } from "../scripts/widgets/weather-api.js";
import { getActiveTheme, getSingleVisibleClock, normalizeSettings } from "../scripts/core/normalize.js";
import { createDefaultSettings } from "../scripts/core/defaults.js";
import { TIME_FORMATS } from "../scripts/core/time-format.js";

const LOCALES = ["en", "ru", "pl", "de", "es", "be", "uk"];
const dictionary = JSON.parse(readFileSync(new URL("../settings/localization.json", import.meta.url), "utf8"));

// Every code Open-Meteo documents for weather_code.
const WMO_CODES = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];

const VALID_CACHE = {
    fetchedAt: 1_700_000_000_000,
    latitude: 52.23,
    longitude: 21.01,
    utcOffsetSeconds: 3600,
    current: { temperature: 4.2, feelsLike: 1.1, humidity: 81, weatherCode: 61, windSpeed: 12, isDay: true },
    hourly: [{ time: "2023-11-14T22:00", weatherCode: 61, temperature: 4, precipitationChance: 60, isDay: false }],
    daily: [{ date: "2023-11-14", weatherCode: 61, max: 6, min: 2, precipitationChance: 70 }]
};

test("every WMO code has its own description and a translated label", () => {
    assert.deepEqual([...KNOWN_WEATHER_CODES].sort((a, b) => a - b), WMO_CODES);
    for (const code of [...WMO_CODES, -1, 1000]) {
        const { labelKey } = describeWeather({ weatherCode: code, isDay: true, windSpeed: 0 });
        for (const locale of LOCALES) {
            assert.ok(dictionary[labelKey]?.[locale], `${labelKey} is missing "${locale}"`);
        }
    }
});

test("clear sky shows the sun by day and stars at night", () => {
    const day = describeWeather({ weatherCode: 0, isDay: true, windSpeed: 0 });
    const night = describeWeather({ weatherCode: 0, isDay: false, windSpeed: 0 });
    assert.equal(day.icon, "clear-day");
    assert.equal(night.icon, "clear-night");
    assert.deepEqual(day.effects.map(effect => effect.name), ["sun"]);
    assert.deepEqual(night.effects.map(effect => effect.name), ["stars"]);
});

test("precipitation, thunder and wind produce matching animations", () => {
    const names = weather => describeWeather(weather).effects.map(effect => effect.name);
    assert.deepEqual(names({ weatherCode: 65, isDay: true, windSpeed: 0 }), ["clouds", "rain"]);
    assert.deepEqual(names({ weatherCode: 66, isDay: true, windSpeed: 0 }), ["clouds", "rain", "snow"]);
    assert.deepEqual(names({ weatherCode: 99, isDay: true, windSpeed: 0 }), ["clouds", "hail", "thunder"]);
    assert.deepEqual(names({ weatherCode: 3, isDay: true, windSpeed: 45 }), ["clouds", "wind"]);

    const windyRain = describeWeather({ weatherCode: 63, isDay: true, windSpeed: 45 }).effects;
    assert.equal(windyRain.find(effect => effect.name === "rain").windy, true);
    assert.equal(windyRain.find(effect => effect.name === "wind").leaves, false);
});

test("temperatures and wind convert to imperial units", () => {
    assert.equal(formatTemperature(20, "metric"), "20°");
    assert.equal(formatTemperature(20, "imperial"), "68°");
    assert.equal(formatTemperature(-0.4, "metric", { withUnit: true }), "0°C");
    assert.equal(formatTemperature(-40, "imperial", { withUnit: true }), "-40°F");
    assert.equal(formatTemperature(null, "metric"), "—");
    assert.equal(Math.round(convertSpeed(100, "imperial")), 62);
    assert.equal(convertSpeed(100, "metric"), 100);
});

test("the forecast starts from today at the place, not from a stale first day", () => {
    // 23:30 UTC on Nov 14 is already Nov 15 in Warsaw (UTC+1).
    const now = Date.UTC(2023, 10, 14, 23, 30);
    assert.equal(localDateAt(3600, now), "2023-11-15");
    assert.equal(localDateAt(-5 * 3600, now), "2023-11-14");

    const daily = ["2023-11-14", "2023-11-15", "2023-11-16"].map(date => ({ date }));
    assert.deepEqual(upcomingDays(daily, 3600, 5, now).map(day => day.date), ["2023-11-15", "2023-11-16"]);
});

test("new weather settings get defaults that keep the old behavior", () => {
    assert.equal(createDefaultSettings().weather.units, "metric");
    assert.equal(normalizeSettings({ weather: { enabled: true, city: "Warsaw" } }).weather.units, "metric");
    assert.equal(normalizeSettings({ weather: { units: "imperial" } }).weather.units, "imperial");
    assert.equal(normalizeSettings({ weather: { units: "kelvin" } }).weather.units, "metric");
    assert.equal(normalizeSettings({ weather: { enabled: true } }).weather.use12Hour, false);
    assert.equal(normalizeSettings({ weather: { use12Hour: true } }).weather.use12Hour, true);
});

test("the forecast follows one visible clock or uses its own hour format", () => {
    const settings = createDefaultSettings();
    const theme = getActiveTheme(settings);
    const [clock] = theme.clocks;

    assert.equal(getSingleVisibleClock(settings), clock);
    for (const format of TIME_FORMATS) {
        clock.timeFormat = format;
        assert.equal(getWeatherTimeFormat(settings), format);
    }

    theme.showTime = false;
    assert.equal(getSingleVisibleClock(settings), null);
    assert.equal(getWeatherTimeFormat(settings), "24");
    settings.weather.use12Hour = true;
    assert.equal(getWeatherTimeFormat(settings), "12");

    theme.showTime = true;
    theme.clocks.push({ ...clock });
    assert.equal(getSingleVisibleClock(settings), null);
    assert.equal(getWeatherTimeFormat(settings), "12");

    theme.clocks.length = 0;
    assert.equal(getSingleVisibleClock(settings), null);
    assert.equal(getWeatherTimeFormat(settings), "12");

    theme.clocks.push(clock);
    assert.equal(getWeatherTimeFormat(settings), clock.timeFormat);
    settings.background.mode = "waves";
    assert.equal(getWeatherTimeFormat(settings), getActiveTheme(settings).clocks[0].timeFormat);
});

test("a valid weather cache is kept, a broken or old-shaped one is dropped", () => {
    assert.deepEqual(normalizeSettings({ weather: { cache: VALID_CACHE } }).weather.cache, VALID_CACHE);

    // Flat shape written by 1.1.0 pre-release builds.
    const flat = { fetchedAt: 1, latitude: 1, longitude: 1, temperature: 1, weatherCode: 0, windSpeed: 1, isDay: true };
    assert.equal(normalizeSettings({ weather: { cache: flat } }).weather.cache, null);

    const brokenCurrent = { ...VALID_CACHE, current: { ...VALID_CACHE.current, temperature: "warm" } };
    assert.equal(normalizeSettings({ weather: { cache: brokenCurrent } }).weather.cache, null);

    const partial = {
        ...VALID_CACHE,
        current: { ...VALID_CACHE.current, feelsLike: undefined, humidity: null },
        daily: [...VALID_CACHE.daily, { date: "tomorrow", weatherCode: 1, max: 1, min: 0 }]
    };
    partial.hourly = [...VALID_CACHE.hourly, { time: "22:00", weatherCode: 1, temperature: 3 }, { time: "2023-11-14T23:00" }];
    const normalized = normalizeSettings({ weather: { cache: partial } }).weather.cache;
    assert.equal(normalized.current.feelsLike, null);
    assert.equal(normalized.current.humidity, null);
    assert.equal(normalized.daily.length, 1);
    assert.equal(normalized.hourly.length, 1);

    // Caches written before the hourly forecast existed are kept, just without hours.
    const withoutHours = { ...VALID_CACHE };
    delete withoutHours.hourly;
    assert.deepEqual(normalizeSettings({ weather: { cache: withoutHours } }).weather.cache.hourly, []);
});

test("the hourly strip starts at the current hour of the place", () => {
    // 21:40 UTC is 22:40 in Warsaw (UTC+1).
    const now = Date.UTC(2023, 10, 14, 21, 40);
    assert.equal(localHourAt(3600, now), "2023-11-14T22");
    const hourly = ["21:00", "22:00", "23:00"].map(time => ({ time: `2023-11-14T${time}` }));
    assert.deepEqual(upcomingHours(hourly, 3600, 24, now).map(hour => hour.time), ["2023-11-14T22:00", "2023-11-14T23:00"]);
    assert.equal(upcomingHours(hourly, 3600, 1, now).length, 1);
});

test("the hourly forecast groups dates at the forecast location across midnight", () => {
    const now = Date.UTC(2026, 11, 31, 21, 30);
    const hourly = ["2026-12-31T22:00", "2026-12-31T23:00", "2027-01-01T00:00", "2027-01-01T01:00"]
        .map(time => ({ time }));
    const days = groupHoursByDate(upcomingHours(hourly, 2 * 3600, 24, now));
    assert.deepEqual([...days], [
        ["2026-12-31", [hourly[1]]],
        ["2027-01-01", hourly.slice(2)]
    ]);
});

test("forecast age uses completed minutes, hours and days", () => {
    const now = Date.UTC(2026, 10, 29, 12);
    const minute = 60_000;
    assert.equal(formatForecastAge(now - 59_999, "en", now), null);
    assert.equal(formatForecastAge(now + minute, "en", now), null);
    assert.equal(formatForecastAge(now - 35 * minute, "en", now), "35 minutes ago");
    assert.equal(formatForecastAge(now - 61 * minute, "en", now), "1 hour ago");
    assert.equal(formatForecastAge(now - 2881 * minute, "en", now), "2 days ago");
    assert.equal(formatForecastAge(now - 35 * minute, "ru", now), "35 минут назад");
});

test("geolocated places get a short name from OpenStreetMap", () => {
    // Trimmed real answer for 52.23,21.01 with accept-language=ru.
    const warsaw = { name: "Варшава", address: { city: "Варшава", state: "Мазовецкое воеводство", country: "Польша" } };
    assert.deepEqual(placeFromNominatim(warsaw), { name: "Варшава", country: "Польша" });

    const village = { address: { village: "Zalesie", county: "powiat piaseczyński", country: "Polska" } };
    assert.deepEqual(placeFromNominatim(village), { name: "Zalesie", country: "Polska" });

    // At sea Nominatim answers 200 with only an error message.
    assert.deepEqual(placeFromNominatim({ error: "Unable to geocode" }), { name: "", country: "" });
    assert.deepEqual(placeFromNominatim(null), { name: "", country: "" });
});

test("translating a typed city keeps the previously selected coordinates", async ({ mock }) => {
    const results = [
        { name: "Bialystok", latitude: 40, longitude: 30, country: "Other country" },
        { name: "Białystok", latitude: 53.13, longitude: 23.16, country: "Poland" }
    ];
    const fetch = mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => ({ results }) }));
    const savedLocation = { name: "Белосток", latitude: 53.13, longitude: 23.16 };

    assert.deepEqual(await findCity("Белосток", "en", savedLocation), results[1]);
    const { searchParams } = new URL(fetch.mock.calls[0].arguments[0]);
    assert.equal(searchParams.get("language"), "en");
    assert.equal(searchParams.get("count"), "10");
    await assert.rejects(findCity("Белосток", "en", { latitude: 0, longitude: 0 }), CityNotFoundError);
});

test("saved weather names retain their language when the UI language changes", () => {
    const location = { name: "Белосток", country: "Польша", latitude: 53.13, longitude: 23.16 };
    assert.equal(normalizeSettings({ weather: { location } }).weather.location.nameLocale, "");
    const settings = normalizeSettings({ locale: "en", weather: { location: { ...location, nameLocale: "ru" } } });
    assert.deepEqual(settings.weather.location, { ...location, nameLocale: "ru" });
});

test("every new weather string exists in all locales", () => {
    const keys = Object.keys(dictionary).filter(key => key.startsWith("weather_"));
    for (const key of keys) {
        for (const locale of LOCALES) assert.ok(dictionary[key][locale], `${key} is missing "${locale}"`);
    }
});
