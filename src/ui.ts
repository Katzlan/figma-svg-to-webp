import JSZip from "jszip";
import type {
  ExportDimensions,
  MainToUiMessage,
  SelectionInfo,
  SelectionItem,
  SvgExportItem,
  UiToMainMessage,
} from "./types";

const selectionList = document.getElementById("selection-list")!;
const selectionBadge = document.getElementById("selection-badge")!;
const figmaSizeLabel = document.getElementById("figma-size-label")!;
const exportSizeLabel = document.getElementById("export-size-label")!;
const sourceW = document.getElementById("source-w") as HTMLInputElement;
const sourceH = document.getElementById("source-h") as HTMLInputElement;
const targetW = document.getElementById("target-w") as HTMLInputElement;
const targetH = document.getElementById("target-h") as HTMLInputElement;
const quality = document.getElementById("quality") as HTMLInputElement;
const sizeWarning = document.getElementById("size-warning")!;

const FRAME_ICON_SVG = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2h5v5H2V2zm7 0h5v5H9V2zM2 9h5v5H2V9zm7 0h5v5H9V9z" fill-rule="evenodd"/></svg>`;

const previewUrls: string[] = [];

const statusEl = document.getElementById("status")!;
const exportBtn = document.getElementById("export-btn") as HTMLButtonElement;
const feedbackLink = document.getElementById("feedback-link") as HTMLAnchorElement;
const scaleButtons = document.querySelectorAll<HTMLButtonElement>("[data-scale]");
const qualityButtons = document.querySelectorAll<HTMLButtonElement>("[data-quality]");

let selection: SelectionItem[] = [];
let baseWidth = 0;
let baseHeight = 0;
let exportScale = 2;
let isExporting = false;

function postToMain(message: UiToMainMessage): void {
  parent.postMessage({ pluginMessage: message }, "*");
}

function setStatus(text: string, type: "normal" | "error" | "success" = "normal"): void {
  statusEl.textContent = text;
  statusEl.className = "status";
  if (type === "error") statusEl.classList.add("error");
  if (type === "success") statusEl.classList.add("success");
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim() || "export";
}

/** trt1.webp, trt1-2.webp, … — одинаковые имена слоёв не затирают друг друга в ZIP */
function uniqueWebpFileNames(names: string[]): string[] {
  const used = new Map<string, number>();
  return names.map((rawName) => {
    const base = sanitizeFileName(rawName);
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    if (count === 0) return `${base}.webp`;
    return `${base}-${count + 1}.webp`;
  });
}

function displayNameForList(items: SelectionItem[], index: number): string {
  const name = items[index].name;
  const sameNameCount = items.filter((i) => i.name === name).length;
  if (sameNameCount <= 1) return name;
  const ordinal = items.slice(0, index + 1).filter((i) => i.name === name).length;
  return `${name} (${ordinal})`;
}

function parsePositiveInt(value: string): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function formatSize(w: number, h: number): string {
  return `${w} × ${h}`;
}

function revokePreviewUrls(): void {
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls.length = 0;
}

function toPreviewBytes(data: Uint8Array | number[] | undefined): Uint8Array | null {
  if (!data || (Array.isArray(data) && data.length === 0)) return null;
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function createPreviewThumb(item: SelectionItem): HTMLElement {
  const thumb = document.createElement("div");
  thumb.className = "selection-list-thumb";

  const bytes = toPreviewBytes(item.previewBytes);
  if (bytes && bytes.length > 0) {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    previewUrls.push(url);
    const img = document.createElement("img");
    img.src = url;
    img.alt = item.name;
    thumb.appendChild(img);
    return thumb;
  }

  thumb.classList.add("selection-list-thumb--empty");
  thumb.innerHTML = FRAME_ICON_SVG;
  return thumb;
}

function renderSelectionList(items: SelectionItem[]): void {
  revokePreviewUrls();
  selectionList.innerHTML = "";

  if (items.length === 0) {
    selectionList.classList.add("empty");
    const empty = document.createElement("li");
    empty.className = "selection-list-empty";
    empty.textContent = "Выделите frame в файле";
    selectionList.appendChild(empty);
    return;
  }

  selectionList.classList.remove("empty");

  items.forEach((item, index) => {
    const li = document.createElement("li");
    li.className = "selection-list-item";
    const label = displayNameForList(items, index);
    li.title = `${label} — ${formatSize(item.sourceWidth, item.sourceHeight)} px`;

    const info = document.createElement("div");
    info.className = "selection-list-info";

    const name = document.createElement("span");
    name.className = "selection-list-name";
    name.textContent = label;

    const size = document.createElement("span");
    size.className = "selection-list-size";
    size.textContent = formatSize(item.sourceWidth, item.sourceHeight);

    info.append(name, size);
    li.append(createPreviewThumb(item), info);
    selectionList.appendChild(li);
  });
}

function getDimensions(): ExportDimensions {
  return {
    sourceWidth: parsePositiveInt(sourceW.value),
    sourceHeight: parsePositiveInt(sourceH.value),
    targetWidth: parsePositiveInt(targetW.value),
    targetHeight: parsePositiveInt(targetH.value),
    quality: Number(quality.value),
  };
}

function validateDimensions(): string | null {
  const d = getDimensions();
  if (
    d.sourceWidth <= 0 ||
    d.sourceHeight <= 0 ||
    d.targetWidth <= 0 ||
    d.targetHeight <= 0
  ) {
    return "Укажите размеры больше 0.";
  }
  if (selection.length === 0) {
    return "Выделите frame или компонент в Figma.";
  }
  return null;
}

function updateSizeWarning(): void {
  const d = getDimensions();
  const large = d.targetWidth > 4096 || d.targetHeight > 4096;
  sizeWarning.classList.toggle("visible", large);
}

function updateExportButton(): void {
  const error = validateDimensions();
  exportBtn.disabled = !!error || isExporting || selection.length === 0;
  scaleButtons.forEach((btn) => {
    btn.disabled = baseWidth <= 0 || baseHeight <= 0;
  });
}

function updateScaleButtons(): void {
  scaleButtons.forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.scale) === exportScale);
  });
}

function updateQualityButtons(): void {
  qualityButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.quality === quality.value);
  });
}

function updateSizeLabels(): void {
  if (baseWidth <= 0 || baseHeight <= 0) {
    figmaSizeLabel.textContent = "—";
    exportSizeLabel.textContent = "—";
    return;
  }

  const targetWVal = parsePositiveInt(targetW.value);
  const targetHVal = parsePositiveInt(targetH.value);

  figmaSizeLabel.textContent = formatSize(baseWidth, baseHeight);
  exportSizeLabel.textContent =
    targetWVal > 0 && targetHVal > 0
      ? formatSize(targetWVal, targetHVal)
      : "—";
}

function applyExportScale(scale: number): void {
  exportScale = scale;
  if (baseWidth > 0 && baseHeight > 0) {
    sourceW.value = String(baseWidth);
    sourceH.value = String(baseHeight);
    targetW.value = String(baseWidth * scale);
    targetH.value = String(baseHeight * scale);
  }
  updateScaleButtons();
  updateSizeLabels();
  updateSizeWarning();
  updateExportButton();
}

function setBaseSize(w: number, h: number): void {
  baseWidth = w;
  baseHeight = h;
  applyExportScale(exportScale);
}

function updateSelectionUI(info: SelectionInfo): void {
  selection = info.items;
  const count = selection.length;

  renderSelectionList(selection);

  if (count === 0) {
    selectionBadge.textContent = "0";
    selectionBadge.classList.remove("active");
    baseWidth = 0;
    baseHeight = 0;
    updateSizeLabels();
    exportBtn.disabled = true;
    scaleButtons.forEach((btn) => (btn.disabled = true));
    return;
  }

  selectionBadge.classList.add("active");
  selectionBadge.textContent = String(count);

  const first = selection[0];
  setBaseSize(first.sourceWidth, first.sourceHeight);
}

function toUint8Array(data: Uint8Array | number[]): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function loadSvgImage(svgBytes: Uint8Array | number[]): Promise<HTMLImageElement> {
  const bytes = toUint8Array(svgBytes);
  return new Promise((resolve, reject) => {
    const blob = new Blob([new Uint8Array(bytes)], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Не удалось загрузить SVG."));
    };
    img.src = url;
  });
}

function configureCanvasContext(ctx: CanvasRenderingContext2D): void {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
}

function getSupersampleScale(width: number, height: number): number {
  const maxDim = Math.max(width, height);
  if (maxDim <= 128) return 4;
  if (maxDim <= 256) return 3;
  if (maxDim <= 512) return 2;
  return 1;
}

function rasterizeToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number
): HTMLCanvasElement {
  const supersample = getSupersampleScale(width, height);
  const renderW = width * supersample;
  const renderH = height * supersample;

  const renderCanvas = document.createElement("canvas");
  renderCanvas.width = renderW;
  renderCanvas.height = renderH;

  const renderCtx = renderCanvas.getContext("2d");
  if (!renderCtx) throw new Error("Canvas недоступен.");

  configureCanvasContext(renderCtx);
  renderCtx.clearRect(0, 0, renderW, renderH);
  renderCtx.drawImage(source, 0, 0, renderW, renderH);

  if (supersample === 1) return renderCanvas;

  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;

  const outCtx = output.getContext("2d");
  if (!outCtx) throw new Error("Canvas недоступен.");

  configureCanvasContext(outCtx);
  outCtx.clearRect(0, 0, width, height);
  outCtx.drawImage(renderCanvas, 0, 0, width, height);

  return output;
}

function canvasToWebpBlob(
  canvas: HTMLCanvasElement,
  qualityValue: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("WebP не поддерживается в этом окружении."));
      },
      "image/webp",
      Math.min(1, Math.max(0.01, qualityValue / 100))
    );
  });
}

async function svgToWebp(
  item: SvgExportItem,
  dimensions: ExportDimensions
): Promise<Blob> {
  const img = await loadSvgImage(item.svgBytes);
  const { sourceWidth, sourceHeight, targetWidth, targetHeight } = dimensions;

  const sameSize =
    sourceWidth === targetWidth && sourceHeight === targetHeight;

  const outputCanvas = sameSize
    ? rasterizeToCanvas(img, targetWidth, targetHeight)
    : rasterizeToCanvas(
        rasterizeToCanvas(img, sourceWidth, sourceHeight),
        targetWidth,
        targetHeight
      );

  return canvasToWebpBlob(outputCanvas, dimensions.quality);
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

async function processExport(items: SvgExportItem[]): Promise<void> {
  const dimensions = getDimensions();
  const error = validateDimensions();
  if (error) {
    setStatus(error, "error");
    return;
  }

  isExporting = true;
  exportBtn.textContent = "Экспорт…";
  updateExportButton();
  setStatus("Конвертация…");

  try {
    const fileNames = uniqueWebpFileNames(items.map((item) => item.name));
    const webpBlobs: { name: string; blob: Blob }[] = [];

    for (let i = 0; i < items.length; i++) {
      const blob = await svgToWebp(items[i], dimensions);
      webpBlobs.push({ name: fileNames[i], blob });
    }

    if (webpBlobs.length === 1) {
      const { name, blob } = webpBlobs[0];
      downloadBlob(blob, name);
      setStatus(`Скачан: ${name} (${exportScale}×)`, "success");
    } else {
      const zip = new JSZip();
      for (const { name, blob } of webpBlobs) {
        zip.file(name, blob);
      }
      const zipBlob = await zip.generateAsync({ type: "blob" });
      downloadBlob(zipBlob, "webp-export.zip");
      setStatus(`Скачан ZIP: ${webpBlobs.length} файлов (${exportScale}×)`, "success");
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ошибка конвертации.";
    setStatus(message, "error");
  } finally {
    isExporting = false;
    exportBtn.textContent = "Экспорт WebP";
    updateExportButton();
  }
}

scaleButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const scale = Number(btn.dataset.scale);
    if (scale >= 1 && scale <= 3) applyExportScale(scale);
  });
});

qualityButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    quality.value = btn.dataset.quality ?? "95";
    updateQualityButtons();
  });
});

exportBtn.addEventListener("click", () => {
  const error = validateDimensions();
  if (error) {
    setStatus(error, "error");
    return;
  }
  setStatus("Экспорт SVG из Figma…");
  postToMain({
    type: "REQUEST_EXPORT",
    payload: getDimensions(),
  });
});

const TELEGRAM_URL = "https://t.me/katzlan";

feedbackLink.addEventListener("click", (event) => {
  event.preventDefault();
  window.open(TELEGRAM_URL, "_blank", "noopener,noreferrer");
});

window.onmessage = (event: MessageEvent) => {
  const msg = event.data.pluginMessage as MainToUiMessage | undefined;
  if (!msg) return;

  if (msg.type === "SELECTION_INFO") {
    updateSelectionUI(msg.payload);
    return;
  }

  if (msg.type === "EXPORT_ERROR") {
    setStatus(msg.payload.message, "error");
    isExporting = false;
    updateExportButton();
    return;
  }

  if (msg.type === "EXPORT_READY") {
    void processExport(msg.payload.items);
  }
};

updateQualityButtons();
postToMain({ type: "REQUEST_SELECTION" });
