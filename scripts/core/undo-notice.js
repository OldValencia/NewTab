const notice = document.getElementById("undo-notice");
const messageElement = document.getElementById("undo-message");
const undoButton = document.getElementById("undo-action");
const UNDO_TIMEOUT_MS = 10000;

const pending = [];
let timer;
let restoring = false;

function render() {
    clearTimeout(timer);
    const entry = pending.at(-1);
    notice.hidden = !entry;
    messageElement.textContent = entry?.message ?? "";
    if (entry && !restoring) timer = setTimeout(expire, UNDO_TIMEOUT_MS);
}

function expire() {
    if (!notice.matches(":hover, :focus-within")) pending.length = 0;
    render();
}

/** A restore action returns a focus target on success, or false to keep it available. */
export function offerUndo(message, restore, { focus = false } = {}) {
    pending.push({ message, restore });
    render();
    if (focus) undoButton.focus({ preventScroll: true });
}

undoButton.addEventListener("click", async () => {
    const entry = pending.at(-1);
    if (!entry || restoring) return;

    restoring = true;
    undoButton.setAttribute("aria-disabled", "true");
    clearTimeout(timer);
    try {
        const focusTarget = await entry.restore();
        if (focusTarget !== false) {
            pending.splice(pending.indexOf(entry), 1);
            if (!pending.length && document.activeElement === undoButton) focusTarget?.focus();
        }
    } finally {
        restoring = false;
        undoButton.removeAttribute("aria-disabled");
        render();
    }
});
