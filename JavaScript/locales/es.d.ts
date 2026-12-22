import type { CanopyLabels } from "../protocol.js";
/** Complete Spanish browser labels; individual properties can be overridden by the host. */
export const labels: Readonly<Required<CanopyLabels>>;
/** Labels the .NET side writes into a page: the script-free fallback and property sheets. */
export const staticLabels: Readonly<{ overflowNote: string; unknownTotal: string; hiddenRows: string; fullReport: string;
  sheetSection: string; sheetSetting: string; sheetValue: string; sheetDefault: string; sheetSource: string; sheetState: string; sheetSet: string; sheetInherited: string; sheetSetHere: string; sheetStored: string; sheetNotStored: string; sheetDescription: string; sheetDetails: string }>;
export default labels;
