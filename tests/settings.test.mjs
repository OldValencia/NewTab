// Run with: node --test tests/
// Fixtures in tests/fixtures/ were captured from a real Firefox profile running version 1.0.2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isLegacySettings, migrateLegacySettings } from "../scripts/core/migration.js";
import { getSearchAppearance, getSearchStyle, normalizeSettings } from "../scripts/core/normalize.js";
import { SEARCH_APPEARANCES } from "../scripts/core/search-style.js";
import { BACKGROUND_MODES, createDefaultSettings } from "../scripts/core/defaults.js";

const loadFixture = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const FRESH = loadFixture("v1.0.2-fresh-install.json");
const CUSTOMIZED = loadFixture("v1.0.2-customized.json");

function withLegacy(base, mutate) {
    const copy = structuredClone(base);
    mutate(copy);
    return copy;
}

test("detects legacy settings", () => {
    assert.equal(isLegacySettings(FRESH), true);
    assert.equal(isLegacySettings(createDefaultSettings()), false);
    assert.equal(isLegacySettings(null), false);
});

test("layout settings are optional and damaged positions fall back safely", () => {
    const defaults = normalizeSettings({});
    assert.equal(defaults.reduceMotion, false);
    assert.equal(defaults.layout.searchPlacement, "off");
    assert.equal(defaults.layout.searchAppearance, "glass");
    assert.deepEqual(defaults.layout.positions, { clocks: null, links: null, weather: null, search: null });

    const settings = normalizeSettings({ reduceMotion: true, layout: {
        searchPlacement: "button",
        searchAppearance: "amber",
        positions: { search: { x: -0.1, y: 1.1 }, links: { x: 0.4, y: 0.2 }, clocks: { x: "0.5", y: 0.5 } }
    } });
    assert.equal(settings.reduceMotion, true);
    assert.equal(settings.layout.searchPlacement, "button");
    assert.equal(settings.layout.searchAppearance, "amber");
    assert.equal(normalizeSettings({ layout: { searchAppearance: "unknown" } }).layout.searchAppearance, "glass");
    assert.deepEqual(settings.layout.positions, { clocks: null, links: { x: 0.4, y: 0.2 }, weather: null, search: { x: 0, y: 1 } });
    assert.deepEqual(normalizeSettings(settings), settings);
});

test("old search placement and style survive when background overrides are added", () => {
    const legacy = normalizeSettings({ background: { mode: "waves" } });
    assert.equal(legacy.layout.searchPlacement, "off");

    const settings = normalizeSettings({
        layout: { searchPlacement: "edge", searchAppearance: "amber" },
        themes: { stars: { searchAppearance: "line" }, waves: { searchAppearance: "unknown" } },
        background: { gallery: { items: [
            { id: "day", photo: null, searchAppearance: "pearl" },
            { id: "night", photo: null, searchAppearance: "graphite" },
            { id: "older-photo", photo: null }
        ] } }
    });
    assert.equal(settings.layout.searchPlacement, "edge");
    assert.equal(getSearchAppearance(settings), "line");
    settings.background.mode = "waves";
    assert.equal(getSearchAppearance(settings), "amber");
    settings.background.mode = "gallery";
    for (const [id, style] of [["day", "pearl"], ["night", "graphite"], ["older-photo", "amber"]]) {
        settings.background.gallery.selectedId = id;
        assert.equal(getSearchAppearance(settings), style);
    }
    assert.deepEqual(normalizeSettings(settings), settings);
});

test("search adjustments respect the global style and separate background presets", () => {
    assert.equal(SEARCH_APPEARANCES.length, 12);
    const input = {
        layout: { searchAppearance: "glass", searchStyle: { width: 500, opacity: 0, ink: "#AABBCC" } },
        themes: { stars: { searchStyle: { fill: "#24142a", blur: 99 } }, waves: { searchAppearance: "sage" } },
        background: { gallery: { items: [{ id: "night", photo: null, searchStyle: { border: -1 } }] } }
    };
    const settings = normalizeSettings(input);
    assert.equal(settings.layout.searchPlacement, "off");
    assert.deepEqual(settings.layout.searchStyle, { width: 500, opacity: 0, ink: "#aabbcc" });
    assert.deepEqual(settings.themes.stars.searchStyle, { blur: 30, fill: "#24142a" });
    assert.equal(getSearchStyle(settings).edgeWidth, 500);
    assert.equal(getSearchStyle(settings).fill, "#24142a");
    assert.equal(getSearchStyle(settings).opacity, 0);
    settings.background.mode = "waves";
    assert.equal(getSearchStyle(settings).width, 390);
    settings.background.mode = "gallery";
    assert.equal(getSearchStyle(settings).width, 500);
    assert.equal(getSearchStyle(settings).border, 0);
    assert.deepEqual(normalizeSettings(settings), settings);
});

test("fresh 1.0.2 install keeps what the user saw", () => {
    const { settings, customImage } = migrateLegacySettings(FRESH);

    assert.equal(customImage, null);
    assert.equal(settings.locale, "en");
    assert.equal(settings.background.mode, "stars");
    assert.deepEqual(settings.links.items.map(link => link.url), FRESH.links.list.map(link => link.url));
    // 1.0.2 never wrote showLinks on a fresh install, so links were hidden.
    assert.equal(settings.links.visible, false);
    assert.equal(settings.links.columns, 3);
    // 1.0.2 loaded all icons through Google, so migrated users keep that (new installs do not).
    assert.equal(settings.links.useGoogleIcons, true);
    assert.equal(createDefaultSettings().links.useGoogleIcons, false);
    assert.equal(settings.weather.enabled, false);
    // Old "#fff" is expanded so the color picker can show it.
    assert.equal(settings.themes.stars.linksColor, "#ffffff");
    assert.equal(settings.background.effects.blobFlow.backgroundColor, "#000000");
    // SF Pro Display is no longer bundled; Inter replaces it.
    assert.equal(settings.themes.stars.clocks[0].timeFont, "Inter");
    assert.equal(settings.themes.stars.clocks[0].dateFont, "Inter");
});

test("customized 1.0.2 profile is fully carried over", () => {
    const { settings } = migrateLegacySettings(CUSTOMIZED);

    assert.equal(settings.locale, "ru");
    assert.equal(settings.background.mode, "blobFlow");
    assert.deepEqual(settings.background.effects.blobFlow, { backgroundColor: "#000000", size: 100, blur: 0 });

    const blobTheme = settings.themes.blobFlow;
    assert.equal(blobTheme.clocks.length, 2);
    assert.equal(blobTheme.clocks[0].timeColor, "#123456");
    assert.equal(blobTheme.clocks[0].timeShadow.blur, 6);
    assert.equal(blobTheme.clocks[0].timeFont, "Verdana");
    assert.equal(settings.themes.stars.linksColor, "#ff8800");

    assert.equal(settings.links.columns, 5);
    assert.equal(settings.links.visible, false);
    assert.equal(settings.weather.enabled, true);
    assert.equal(settings.weather.city, "Warsaw");
    assert.equal(settings.weather.location, null);
    assert.deepEqual(settings.bookmarks, {
        enabled: true,
        openByDefault: true,
        showEmptyFolders: false,
        openInNewTab: false,
        pinned: ["toolbar_____"]
    });
});

test("every background mode always has a theme (fixes the 1.0.1 image-mode crash)", () => {
    // Profiles created by 1.0.1+ had no bg["custom-image"] entry at all.
    const legacy = withLegacy(FRESH, s => { s.bg.bgMode = "custom-image"; });
    const { settings } = migrateLegacySettings(legacy);

    assert.equal(settings.background.mode, "customImage");
    for (const mode of BACKGROUND_MODES) {
        assert.ok(settings.themes[mode].clocks.length >= 1, `theme for ${mode}`);
    }
});

test("custom image moves out of the settings object", () => {
    const image = "data:image/png;base64,iVBORw0KGgo=";
    const legacy = withLegacy(FRESH, s => {
        s.bg.bgMode = "custom-image";
        s.bg.bgSource = "custom";
        s.bg.bgImage = image;
        s.bg.bgBlur = "12";
    });
    const { settings, customImage } = migrateLegacySettings(legacy);

    assert.equal(customImage, image);
    assert.ok(!JSON.stringify(settings).includes("base64"));
    assert.equal(settings.background.imageFilters.blur, 12);
});

test("Pixabay modes become the online photo mode", () => {
    const dynamic = withLegacy(FRESH, s => {
        s.bg.bgMode = "dynamic-search";
        s.bg.bgSource = "dynamic";
        s.bg.bgImage = "https://pixabay.com/get/abc.jpg";
        s.bg.dynamicTag = "mountains";
        s.bg.dynamicInterval = "15";
    });
    const dynamicResult = migrateLegacySettings(dynamic).settings.background;
    assert.equal(dynamicResult.mode, "onlinePhoto");
    assert.equal(dynamicResult.onlinePhoto.query, "mountains");
    assert.equal(dynamicResult.onlinePhoto.interval, "15");
    assert.equal(dynamicResult.onlinePhoto.current.url, "https://pixabay.com/get/abc.jpg");

    const picked = withLegacy(dynamic, s => {
        s.bg.bgMode = "search-image";
        s.bg.bgSource = "search";
    });
    assert.equal(migrateLegacySettings(picked).settings.background.onlinePhoto.interval, "never");
});

test("legacy values with wrong types are repaired", () => {
    const legacy = withLegacy(CUSTOMIZED, s => {
        s.links.showLinks = "true";
        const clock = s.bg.blobFlow.customization.clocks[1];
        clock.timezone = "+3";
        clock.timeFormat = "custom";
        clock.timeShadow.color = null; // 1.0.2 stored NaN (serialized as null) after a right-click reset
        s.bg.stars.customization.elements = 1;
        s.bg.stars.customization.clocks.push({ timeFont: "Arial" }); // hidden leftover clock
    });
    const { settings } = migrateLegacySettings(legacy);
    const clock = settings.themes.blobFlow.clocks[1];

    assert.equal(settings.links.visible, true);
    assert.equal(clock.timezone, "Etc/GMT-3");
    assert.equal(clock.timeFormat, "custom");
    assert.equal(clock.timeShadow.color, "#000000");
    assert.equal(settings.themes.stars.clocks.length, 1);
});

test("weather coordinates from the geolocation button are kept", () => {
    const legacy = withLegacy(FRESH, s => { s.weatherWidget.weatherCity = "52.23,21.01"; });
    const { weather } = migrateLegacySettings(legacy).settings;
    assert.equal(weather.city, "");
    assert.deepEqual(weather.location, { latitude: 52.23, longitude: 21.01, name: "", country: "", nameLocale: "" });
});

test("icons cached by 1.0.2 are kept only when they belong to the current URL", () => {
    const legacy = withLegacy(FRESH, s => {
        s.links.list[0].cachedUrl = s.links.list[0].url;
        s.links.list[0].cachedFavicon = "data:image/png;base64,AAAA";
        s.links.list[1].cachedUrl = "https://old.example";
        s.links.list[1].cachedFavicon = "data:image/png;base64,BBBB";
    });
    const { items } = migrateLegacySettings(legacy).settings.links;
    assert.equal(items[0].icon, "data:image/png;base64,AAAA");
    assert.equal(items[1].icon, undefined);
});

test("normalizing current settings is idempotent", () => {
    const { settings } = migrateLegacySettings(CUSTOMIZED);
    assert.deepEqual(normalizeSettings(structuredClone(settings)), settings);
    assert.deepEqual(normalizeSettings(createDefaultSettings()), createDefaultSettings());
});

test("garbage input falls back to defaults", () => {
    assert.deepEqual(normalizeSettings(null), createDefaultSettings());
    assert.deepEqual(normalizeSettings("nope"), createDefaultSettings());

    const repaired = normalizeSettings({ background: { mode: "unknown" }, links: { columns: 99, items: [null, 5] } });
    assert.equal(repaired.background.mode, "stars");
    assert.equal(repaired.links.columns, 10);
    assert.deepEqual(repaired.links.items, []);
});

test("clocks saved before 1.1.0 get the new options with the old look", () => {
    const { settings } = migrateLegacySettings(CUSTOMIZED);
    for (const mode of BACKGROUND_MODES) {
        const theme = settings.themes[mode];
        assert.equal(theme.clocksLayout, "row");
        for (const clock of theme.clocks) {
            assert.equal(clock.style, "digital");
            assert.equal(clock.timeSize, 64);
            assert.equal(clock.dateSize, 20);
            assert.equal(clock.showSeconds, false);
            assert.equal(clock.blinkColon, false);
            assert.equal(clock.showLabel, false);
            assert.equal(clock.label, "");
        }
    }
});

test("broken clock options are repaired", () => {
    const raw = createDefaultSettings();
    Object.assign(raw.themes.stars.clocks[0], { style: "sundial", timeSize: 900, dateSize: "big", label: "x".repeat(100) });
    raw.themes.stars.clocksLayout = "diagonal";
    const theme = normalizeSettings(raw).themes.stars;
    assert.equal(theme.clocksLayout, "row");
    assert.equal(theme.clocks[0].style, "digital");
    assert.equal(theme.clocks[0].timeSize, 160);
    assert.equal(theme.clocks[0].dateSize, 20);
    assert.equal(theme.clocks[0].label.length, 40);
});
