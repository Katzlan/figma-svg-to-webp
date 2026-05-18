export interface SelectionItem {
  id: string;
  name: string;
  sourceWidth: number;
  sourceHeight: number;
  previewBytes?: Uint8Array;
}

export interface SelectionInfo {
  items: SelectionItem[];
}

export interface SvgExportItem {
  id: string;
  name: string;
  sourceWidth: number;
  sourceHeight: number;
  svgBytes: Uint8Array;
}

export interface ExportDimensions {
  sourceWidth: number;
  sourceHeight: number;
  targetWidth: number;
  targetHeight: number;
  quality: number;
}

export type MainToUiMessage =
  | { type: "SELECTION_INFO"; payload: SelectionInfo }
  | { type: "EXPORT_READY"; payload: { items: SvgExportItem[] } }
  | { type: "EXPORT_ERROR"; payload: { message: string } };

export type UiToMainMessage =
  | { type: "REQUEST_SELECTION" }
  | { type: "REQUEST_EXPORT"; payload: ExportDimensions };
