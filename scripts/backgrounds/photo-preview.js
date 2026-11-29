import { relativeLuminance } from "../core/color.js";

const PREVIEW_SIZE = 160;

export async function loadPhotoForSampling(url) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    try {
        await image.decode();
        return image;
    } catch {
        // A remote image can be displayed even when its server disallows pixel reads.
        return null;
    }
}

function drawPhoto(context, image, width, height, fit) {
    const { naturalWidth, naturalHeight } = image;
    if (fit === "repeat") {
        context.fillStyle = context.createPattern(image, "repeat");
        context.fillRect(0, 0, width, height);
        return;
    }
    if (fit === "stretch") {
        context.drawImage(image, 0, 0, width, height);
        return;
    }

    const scaleX = width / naturalWidth;
    const scaleY = height / naturalHeight;
    let scale = 1;
    if (fit === "cover") scale = Math.max(scaleX, scaleY);
    if (fit === "contain") scale = Math.min(scaleX, scaleY);
    const drawnWidth = naturalWidth * scale;
    const drawnHeight = naturalHeight * scale;
    context.drawImage(image, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
}

export function createPhotoPreview(image, { fit, blur, brightness, vignette }, width, height) {
    if (!image?.naturalWidth || !image.naturalHeight || width <= 0 || height <= 0) return null;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, PREVIEW_SIZE / Math.max(width, height));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return null;
    context.scale(scale, scale);
    context.filter = `blur(${blur * scale}px) brightness(${brightness}%)`;
    drawPhoto(context, image, width, height, fit);

    if (vignette > 0) {
        context.filter = "none";
        context.translate(width / 2, height / 2);
        // CSS's farthest-corner ellipse reaches every corner of the screen.
        context.scale(width / Math.SQRT2, height / Math.SQRT2);
        const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1);
        gradient.addColorStop(0.6, "transparent");
        gradient.addColorStop(1, `rgba(0,0,0,${vignette * 0.008})`);
        context.fillStyle = gradient;
        context.fillRect(-1, -1, 2, 2);
    }

    try {
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        return { data, width: canvas.width, height: canvas.height, scale };
    } catch {
        return null;
    }
}

export function samplePhotoPreview(preview, bounds) {
    if (!preview || !bounds.width || !bounds.height) return [];
    const { data, width, height, scale } = preview;
    const left = Math.max(0, Math.floor(bounds.left * scale));
    const top = Math.max(0, Math.floor(bounds.top * scale));
    const right = Math.min(width, Math.ceil(bounds.right * scale));
    const bottom = Math.min(height, Math.ceil(bounds.bottom * scale));
    const samples = [];
    for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
            const offset = (y * width + x) * 4;
            samples.push(relativeLuminance(data[offset], data[offset + 1], data[offset + 2]));
        }
    }
    return samples;
}
