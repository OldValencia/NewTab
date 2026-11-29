/**
 * In-page replacements for window.confirm / window.alert, using #confirm-modal.
 */
import { t } from "./i18n.js";

const modal = document.getElementById("confirm-modal");
const titleElement = document.getElementById("confirm-title");
const messageElement = document.getElementById("confirm-message");
const yesButton = document.getElementById("confirm-yes");
const noButton = document.getElementById("confirm-no");

let resolveCurrent = null;

export function isDialogOpen() {
    return modal.open;
}

function closeDialog(answer) {
    const resolve = resolveCurrent;
    resolveCurrent = null;
    modal.close();
    resolve?.(answer);
}

yesButton.addEventListener("click", () => closeDialog(true));
noButton.addEventListener("click", () => closeDialog(false));
modal.addEventListener("cancel", event => {
    event.preventDefault();
    closeDialog(false);
});

function openDialog(message, { title, yesText, noText, destructive = false }) {
    if (modal.open) closeDialog(false);

    titleElement.textContent = title ?? "";
    titleElement.hidden = !title;
    modal.setAttribute("aria-labelledby", title ? titleElement.id : messageElement.id);
    if (title) modal.setAttribute("aria-describedby", messageElement.id);
    else modal.removeAttribute("aria-describedby");
    messageElement.textContent = message;
    yesButton.textContent = yesText;
    yesButton.classList.toggle("panel-action-danger", destructive);
    noButton.textContent = noText ?? "";
    noButton.hidden = !noText;

    return new Promise(resolve => {
        resolveCurrent = resolve;
        modal.showModal();
        (noText ? noButton : yesButton).focus();
    });
}

/** Resolves to true when the user confirms. */
export function confirmDialog(message, { title, yesText = t("modal_confirm_yes_button_html_default"), destructive } = {}) {
    return openDialog(message, { title, yesText, noText: t("dialog_cancel_button"), destructive });
}

/** Shows a message with a single OK button. */
export function messageDialog(message) {
    return openDialog(message, { yesText: t("dialog_ok_button") });
}
