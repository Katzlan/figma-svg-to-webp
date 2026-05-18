/// <reference types="@figma/plugin-typings" />

import type {
  MainToUiMessage,
  SelectionInfo,
  SelectionItem,
  SvgExportItem,
  UiToMainMessage,
} from "./types";

const EXPORTABLE_TYPES = new Set([
  "FRAME",
  "COMPONENT",
  "INSTANCE",
  "GROUP",
  "SECTION",
  "COMPONENT_SET",
  "BOOLEAN_OPERATION",
  "VECTOR",
  "STAR",
  "LINE",
  "ELLIPSE",
  "POLYGON",
  "RECTANGLE",
]);

figma.showUI(__html__, { width: 360, height: 520, themeColors: true });

function isExportable(node: SceneNode): boolean {
  return EXPORTABLE_TYPES.has(node.type);
}

function getExportableNodes(): SceneNode[] {
  return figma.currentPage.selection.filter(isExportable);
}

const PREVIEW_SIZE = 48;

async function exportPreview(node: SceneNode): Promise<Uint8Array | undefined> {
  try {
    const w = node.width;
    const h = node.height;
    if (w <= 0 || h <= 0) return undefined;

    const constraint =
      w >= h
        ? ({ type: "WIDTH", value: PREVIEW_SIZE } as const)
        : ({ type: "HEIGHT", value: PREVIEW_SIZE } as const);

    return await node.exportAsync({ format: "PNG", constraint });
  } catch (_err) {
    return undefined;
  }
}

async function buildSelectionInfo(): Promise<SelectionInfo> {
  const nodes = getExportableNodes();

  const items = await Promise.all(
    nodes.map(async (node): Promise<SelectionItem> => {
      const previewBytes = await exportPreview(node);
      return {
        id: node.id,
        name: node.name,
        sourceWidth: Math.round(node.width),
        sourceHeight: Math.round(node.height),
        previewBytes,
      };
    })
  );

  return { items };
}

function postToUi(message: MainToUiMessage): void {
  figma.ui.postMessage(message);
}

async function sendSelectionInfo(): Promise<void> {
  postToUi({ type: "SELECTION_INFO", payload: await buildSelectionInfo() });
}

async function exportSelection(
  dimensions: UiToMainMessage & { type: "REQUEST_EXPORT" }
): Promise<void> {
  const nodes = getExportableNodes();

  if (nodes.length === 0) {
    postToUi({
      type: "EXPORT_ERROR",
      payload: { message: "Выделите frame или компонент для экспорта." },
    });
    return;
  }

  const { sourceWidth, sourceHeight, targetWidth, targetHeight } =
    dimensions.payload;

  if (
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    targetWidth <= 0 ||
    targetHeight <= 0
  ) {
    postToUi({
      type: "EXPORT_ERROR",
      payload: { message: "Размеры должны быть больше 0." },
    });
    return;
  }

  try {
    const items: SvgExportItem[] = [];

    for (const node of nodes) {
      const svgBytes = await node.exportAsync({ format: "SVG" });
      items.push({
        id: node.id,
        name: node.name,
        sourceWidth: Math.round(node.width),
        sourceHeight: Math.round(node.height),
        svgBytes,
      });
    }

    postToUi({
      type: "EXPORT_READY",
      payload: {
        items,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Не удалось экспортировать SVG.";
    postToUi({ type: "EXPORT_ERROR", payload: { message } });
  }
}

figma.ui.onmessage = (msg: UiToMainMessage) => {
  if (msg.type === "REQUEST_SELECTION") {
    void sendSelectionInfo();
    return;
  }

  if (msg.type === "REQUEST_EXPORT") {
    void exportSelection(msg);
  }
};

figma.on("selectionchange", () => {
  void sendSelectionInfo();
});

void sendSelectionInfo();
