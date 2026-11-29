/**
 * Export / import of all settings as a JSON file (replaces the old "Cloud Save").
 * Files exported by 1.0.x-style settings objects are migrated on import.
 */
import { getSettings, replaceSettings } from "../core/settings.js";
import { CUSTOM_IMAGE_KEY, loadCustomImage } from "../core/image-store.js";
import { galleryImageEntries, loadGalleryImages } from "../core/gallery-images.js";
import { isLegacySettings, migrateLegacySettings } from "../core/migration.js";
import { normalizeSettings } from "../core/normalize.js";
import { confirmDialog, messageDialog } from "../core/dialog.js";
import { t } from "../core/i18n.js";
import { isPlainObject } from "../core/utils.js";

const BACKUP_FORMAT = "newtab-extension-backup";

const exportButton = document.getElementById("export-settings");
const importButton = document.getElementById("import-settings");
const fileInput = document.getElementById("import-settings-file");

const localGalleryIds = settings => settings.background.gallery.items.filter(item => !item.photo).map(item => item.id);

async function exportSettings() {
    const settings = structuredClone(getSettings());
    const [customImage, galleryImages] = await Promise.all([loadCustomImage(), loadGalleryImages(localGalleryIds(settings))]);
    const backup = {
        format: BACKUP_FORMAT,
        exportedAt: new Date().toISOString(),
        extensionVersion: browser.runtime.getManifest().version,
        settings,
        customImage,
        galleryImages
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `newtab-settings-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Accepts our backup files and raw 1.0.x settings objects. */
function parseBackup(json) {
    const data = JSON.parse(json);

    if (isPlainObject(data) && data.format === BACKUP_FORMAT && isPlainObject(data.settings)) {
        const customImage = typeof data.customImage === "string" && data.customImage.startsWith("data:image/")
            ? data.customImage
            : null;
        const galleryImages = isPlainObject(data.galleryImages) ? data.galleryImages : {};
        return { settings: normalizeSettings(data.settings), customImage, galleryImages };
    }
    if (isLegacySettings(data)) return migrateLegacySettings(data);

    throw new Error("Not a settings backup");
}

async function importSettings(file) {
    let backup;
    try {
        backup = parseBackup(await file.text());
    } catch (error) {
        console.warn("Could not import settings:", error);
        await messageDialog(t("backup_import_invalid_file"));
        return;
    }

    if (!await confirmDialog(t("backup_import_confirm"))) return;

    try {
        const assets = galleryImageEntries(localGalleryIds(backup.settings), backup.galleryImages ?? {});
        if (backup.customImage) assets[CUSTOM_IMAGE_KEY] = backup.customImage;
        if (!await replaceSettings(backup.settings, assets)) throw new Error("Settings were not saved");
        location.reload();
    } catch (error) {
        console.warn("Could not restore backup:", error);
        await messageDialog(t("backup_restore_error"));
    }
}

export function initBackupSection() {
    exportButton.addEventListener("click", exportSettings);
    importButton.addEventListener("click", () => {
        fileInput.value = "";
        fileInput.click();
    });
    fileInput.addEventListener("change", () => {
        const [file] = fileInput.files;
        if (file) importSettings(file);
    });
}
