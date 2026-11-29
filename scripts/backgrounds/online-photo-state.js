import { pickNextPhoto } from "./online-photo.js";

const STORAGE_KEY = "onlinePhotoState";
const LOCK_NAME = "newtab-online-photo";
const RETRY_DELAY_MS = 5 * 60 * 1000;

export function onOnlinePhotoChange(listener) {
    browser.storage.onChanged.addListener((changes, area) => {
        const state = changes[STORAGE_KEY]?.newValue;
        if (area === "local" && state) listener(state);
    });
}

export async function readOnlinePhotoState(config) {
    const stored = await browser.storage.local.get(STORAGE_KEY);
    const state = stored[STORAGE_KEY];
    if (state?.query === config.query) return state;

    // The photo cache was part of settings before it was shared independently.
    const legacy = !state && config.queueQuery === config.query;
    return {
        query: config.query,
        current: legacy ? config.current : null,
        queue: legacy ? config.queue : [],
        queueQuery: config.query,
        lastChangedAt: legacy ? config.lastChangedAt : 0,
        retryAt: 0
    };
}

export function nextOnlinePhoto(config, shown, { manual = false, isCurrent }) {
    // Keep the async fetch and the storage write under the same lock. Waiting tabs can reuse
    // the winning result without advancing the queue again or touching unrelated settings.
    const advance = async () => {
        const state = await readOnlinePhotoState(config);
        if (!isCurrent() || state.lastChangedAt !== shown.lastChangedAt ||
            state.retryAt !== shown.retryAt || state.current?.url !== shown.current?.url) return state;
        if (!manual && state.retryAt > Date.now()) return state;

        let next;
        try {
            next = { ...state, ...await pickNextPhoto(state), lastChangedAt: Date.now(), retryAt: 0 };
        } catch (error) {
            console.warn("Could not load an online photo:", error);
            next = { ...state, retryAt: Date.now() + RETRY_DELAY_MS };
        }

        if (isCurrent()) await browser.storage.local.set({ [STORAGE_KEY]: next });
        return next;
    };
    return navigator.locks?.request(LOCK_NAME, advance) ?? advance();
}
