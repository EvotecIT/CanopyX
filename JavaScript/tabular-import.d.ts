import type { DataGrid, GridHostOptions } from "./grid.d.ts";

export interface TabularImportOptions {
  /** Accessible name of the loaded report grid. */
  label?: string;
  theme?: "light" | "dark";
  /** An optional export font to use in place of the browser reporting runtime's default PDF faces. */
  pdfFonts?: GridHostOptions["pdfFonts"];
}

export interface TabularImport {
  /** The current validated, editable report. Reading a replacement file leaves this report intact. */
  readonly grid: DataGrid | undefined;
  /** Abort active reads, dispose the report grid and remove the import panel. */
  destroy(): void;
}

/** Mount an opt-in import panel within the given host. Load the CanopyX reporting runtime and import stylesheet first. */
export function mountTabularImport(host: HTMLElement, options?: TabularImportOptions): TabularImport;
