// Flows (docs/flow.md): guided forms with steps, typed fields, conditions as data, validation, a review page and one
// proposal to the host. The flow entry point (@evotecit/canopyx/flow) and the grid entry points create them; the flow entry
// point also carries the UI factories, so a page with menus, selects or toasts beside its flows needs no data view entry point.
import type { CanopyPlugin } from "./plugins.js";
import type { UiApi } from "./ui.js";
export * from "./ui.js";

/** A value a field holds: text, a number, a boolean, a list of values, rows of a records field, picked records, or nothing. Secrets never have one. */
/** A signature field's answer: the drawing or typed name as an SVG document and as a PNG data URI. */
export interface FlowSignature { readonly svg: string; readonly png: string }
/** A file of a file field's answer: the name without a path, the MIME type the browser reported (may be empty), the byte length and the bytes in standard base64. */
export interface FlowFile { readonly name: string; readonly type: string; readonly size: number; readonly data: string }
export type FlowValue = string | number | boolean | null | readonly (string | number | boolean)[] | readonly FlowRecordRow[] | readonly FlowPickedRecord[] | FlowSignature | readonly FlowFile[];

/** A row of a records field: a cell per column; a hidden column's cell holds any JSON value. */
export type FlowRecordRow = Readonly<Record<string, FlowRecordCell | readonly FlowRecordSubRow[] | FlowJsonValue>>;

/** Any JSON value, as a hidden records column carries it. */
export type FlowJsonValue = string | number | boolean | null | readonly FlowJsonValue[] | { readonly [name: string]: FlowJsonValue };

/** A row inside a records cell. Its sub-cells use the existing scalar column kinds. */
export type FlowRecordSubRow = Readonly<Record<string, FlowRecordCell>>;

export type FlowRecordCell = string | number | boolean | readonly string[] | null;

type FlowHeldRecordCell = FlowRecordCell | readonly (string | null)[];
type FlowHeldRecordSubRow = Readonly<Record<string, FlowHeldRecordCell>>;

/** A held initial value (`held` names its field), including null items in lists inside records and sub-records. */
export type FlowHeldValue = readonly (string | null)[] |
  readonly Readonly<Record<string, FlowHeldRecordCell | readonly FlowHeldRecordSubRow[] | FlowJsonValue>>[];

/** A current answer or starting value, including a held value copied unchanged from the document. */
export type FlowAnswerValue = FlowValue | FlowHeldValue;

/** A record a pick step chose: its id and the label the tray and the review page show. */
export interface FlowPickedRecord { readonly id: string; readonly label: string }

/** The field types: the shared grid editors, the types flows add, and custom editors. */
export type FlowFieldType = "text" | "number" | "date" | "datetime" | "time" | "select" | "toggle" | "lookup" | "choice" | "multiChoice"
  | "textarea" | "list" | "secret" | "duration" | "records" | "custom" | "rating" | "signature" | "file";

/** A condition operator, from the filter builder's grammar. */
export type FlowOperator = "eq" | "ne" | "gt" | "ge" | "lt" | "le" | "contains" | "notContains" | "startsWith" | "endsWith" | "matches" | "notMatches"
  | "in" | "notIn" | "between" | "isNull" | "isNotNull";

/** A condition as data: groups of predicates joined by and, or and none. At most eight levels, 64 groups and 64 predicates. */
export interface FlowCondition {
  operator: "and" | "or" | "none";
  filters?: readonly { field: string; operator: FlowOperator; values?: readonly (string | number | boolean)[] }[];
  groups?: readonly FlowCondition[];
}

/** A choice: a value, and how readers see it. */
export interface FlowOption {
  value: string | number | boolean;
  label?: string;
  description?: string;
  badge?: string;
  /** Shown beside a choice that cannot be picked. */
  disabledReason?: string;
  /** Multiple choice: the heading the option sits under. */
  group?: string;
}

/** A field's checks: lengths and patterns for text, ranges for numbers, moments and durations, counts and item rules for lists. */
export interface FlowValidation {
  min?: number | string;
  max?: number | string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  message?: string;
  minItems?: number;
  maxItems?: number;
  item?: "email" | "host" | "ip" | "cidr" | "url";
  itemPattern?: string;
  /** Text fields: the shape the answer must have; the hint shows an example and the server checks it too. */
  format?: "email" | "host" | "ip" | "ipv4" | "ipv6" | "cidr" | "url" | "mac" | "guid" | "phone" | "date" | "time" | "dateTime";
}

/** A field of a flow step. */
export interface FlowField {
  id: string;
  type: FlowFieldType;
  label: string;
  help?: string;
  /** An empty input's hint, or the text of a select's empty choice. */
  placeholder?: string;
  required?: boolean;
  readOnly?: boolean;
  default?: FlowValue;
  when?: FlowCondition;
  width?: "full" | "half";
  parameter?: string;
  /** The setting it writes, as dot-separated names; the host prepares parent objects before applying the JSON patch. */
  path?: string;
  sensitive?: boolean;
  /** What the review shows when the answer is empty, in place of the Not provided label. */
  emptyText?: string;
  validation?: FlowValidation;
  options?: readonly FlowOption[];
  /** Choice fields: cards (default up to five options) or a list. */
  display?: "cards" | "list";
  /** Choice cards: balanced rows (auto, the default), one row, a grid of layoutColumns, or a stack. One column on a narrow host. */
  layout?: "auto" | "row" | "grid" | "stack";
  /** A grid layout's columns, 2 to 6; 2 when absent. */
  layoutColumns?: number;
  onText?: string;
  offText?: string;
  rows?: number;
  step?: number;
  /** Date and time fields: always take seconds, and show them on the review. Without it the field takes whole minutes and shows seconds only for a value that has them. */
  seconds?: boolean;
  /** Rating fields: the number of stars, 2 to 10 (default 5). The value is a whole number from 1 to it. */
  scale?: number;
  /** Text fields: a hint of the expected shape, such as "AAA-0000", shown under the label; pair it with validation.pattern. */
  mask?: string;
  /** File fields: the accepted types, as MIME types (application/pdf), wildcards (image/*) or extensions (.pem); any file when absent. */
  accept?: readonly string[];
  /** File fields: the largest file in bytes, 1 to 8388608 (default 4194304). */
  maxBytes?: number;
  /** File fields: up to 20 files instead of one; validation.minItems and maxItems count them. */
  multiple?: boolean;
  /** Secrets: a blank answer keeps the stored value. */
  keepWhenBlank?: boolean;
  /** Optional stored secrets that keep a blank value: the reader may clear the stored value, which the proposal says as "clear". */
  clearable?: boolean;
  /** Secrets: false hides the reveal button. */
  reveal?: boolean;
  units?: readonly ("seconds" | "minutes" | "hours" | "days")[];
  /** Custom fields: the registered editor's name. */
  editor?: string;
  /** Select, choice, multiple-choice and lookup fields: "host" takes the options from hooks.options (or an endpoint).
   *  "search" (lookup and multiple choice) asks it again with the text the reader types. */
  source?: "document" | "host" | "search";
  /** The fields (at most 16, never secrets) whose change reloads host options, or empties this answer. */
  dependsOn?: readonly string[];
  /** Records fields: the columns of each row, 1 to 16 in the table and up to 32 more marked detail. */
  columns?: readonly FlowRecordColumn[];
}

/** A column of a records field. */
export interface FlowRecordColumn {
  id: string;
  title: string;
  /** list: an array of strings, one per line or, with options, a check box each; duration: an ISO 8601 duration (PT1.5S); byteSize: whole bytes, edited in binary units (1 KB = 1,024 bytes). */
  type?: "text" | "number" | "date" | "time" | "select" | "toggle" | "list" | "duration" | "byteSize" | "records" | "secret";
  required?: boolean;
  /** Shown only in the row's details dialog (an Edit button on each row), not as a table column. */
  detail?: boolean;
  /** Secret columns only. Defaults to true when a value is stored. */
  keepWhenBlank?: boolean;
  /** Secret columns only. Whether the input can be revealed. Defaults to true. */
  reveal?: boolean;
  /** A non-secret scalar row key for the dialog title and review. At most one per records list. */
  key?: boolean;
  /**
   * Never shown: the cell holds any JSON value, which travels with its row through edits, moves and key changes, and a new
   * row's cell is null. Takes no type, checks, options or width; never a key, detail or sub-column. Up to 32 per field.
   */
  hidden?: boolean;
  options?: readonly FlowOption[];
  validation?: { min?: number; max?: number; minLength?: number; maxLength?: number; pattern?: string; message?: string };
  /** Minimum column width in pixels, 60 to 480. */
  width?: number;
  /** Scalar sub-columns, in order. Required for a records column, which must have detail: true. */
  columns?: readonly (Omit<FlowRecordColumn, "type" | "columns" | "maxItems" | "detail"> & {
    type?: Exclude<FlowRecordColumn["type"], "records">; detail?: false; hidden?: false;
  })[];
  /** Item limit for a records column (1 to 1,000). Defaults to 100. */
  maxItems?: number;
}

/** A row's original address in its baseline list. Positions start at zero. */
export type FlowRecordRowAddress = { key: string | number | boolean } | { index: number };

/** A marker for a stored record secret. Its value stays with the host. */
export interface FlowStoredRecordSecret {
  field: string;
  row: FlowRecordRowAddress;
  column: string;
  parent?: { row: FlowRecordRowAddress; column: string };
}

/** One current row, with its original address if it existed and mappings for nested records with secrets. */
export interface FlowRecordRowMapping {
  from?: FlowRecordRowAddress;
  children?: Record<string, readonly FlowRecordRowMapping[]>;
}

/** A server check of some answers, such as "Send a test message", run through hooks.check (or an endpoint). */
export interface FlowCheck {
  id: string;
  label: string;
  description?: string;
  /** Section heading on the form and review. Defaults to the localized Checks heading. */
  heading?: string;
  /** Up to 64 field dependencies. A change marks the result stale. The hook reads named secrets through secret(id). */
  fields?: readonly string[];
  /** "pass" blocks Next until it passes on the current answers; "run" until it ran on them without failing. */
  required?: "pass" | "run";
}

/** A pick step's picker: a grid or tree view whose selection is the step's answer. */
export interface FlowPick {
  field: {
    id: string; label?: string; help?: string; required?: boolean; when?: FlowCondition; parameter?: string; path?: string; sensitive?: boolean;
    emptyText?: string; validation?: Pick<FlowValidation, "minItems" | "maxItems" | "message">; default?: readonly FlowPickedRecord[];
  };
  /** The grid or tree view document (canopyx/2). */
  view: Readonly<Record<string, unknown>>;
  /** The view column whose value labels a picked record. */
  label: string;
  /** Whether the tray of picked records shows (default true). */
  tray?: boolean;
  height?: number;
}

/** A preset the reader can start from. */
export interface FlowPreset { id: string; label: string; description?: string; values: Readonly<Record<string, FlowValue>> }

/** A section of a step: a heading over some of its fields, or over fields the host supplies. */
export interface FlowSection {
  id: string;
  label: string;
  description?: string;
  /** The section's own fields; none when its fields come from the host. */
  fields?: readonly FlowField[];
  when?: FlowCondition;
  /** "host": hooks.fields (or an endpoint) supplies the fields as the step opens, and again when a field in dependsOn changes. */
  source?: "host";
  dependsOn?: readonly string[];
}

/** A step: a form, a page of text, a pick step, or the review page (which comes last). */
export interface FlowStep {
  id: string;
  title?: string;
  description?: string;
  type?: "form" | "info" | "pick" | "review";
  /** Information steps: at most 32 read-only facts, with full wrapped plain-text values up to 32768 characters. Never submitted as answers. */
  facts?: readonly { readonly label: string; readonly value: string }[];
  fields?: readonly FlowField[];
  sections?: readonly FlowSection[];
  when?: FlowCondition;
  optional?: boolean;
  /** Review steps: the text above the submit button. */
  declaration?: string;
  /** Review steps in edit mode: whether only changed answers show first (default true). */
  changesOnly?: boolean;
  /** Form steps: server checks (at most 8). */
  checks?: readonly FlowCheck[];
  /** Task lists: the heading the task sits under. */
  group?: string;
  /** Pick steps: the picker. */
  pick?: FlowPick;
  /** Review steps: a text the reader types before submitting. dependsOnChecks binds it to current results. */
  confirm?: { label: string; text?: string; field?: string; dependsOnChecks?: readonly string[] };
  /** Review steps: a box the reader ticks while the condition holds. dependsOnChecks binds it to current results. */
  acknowledge?: { label: string; when?: FlowCondition; dependsOnChecks?: readonly string[] };
  /** Review steps: true says the review page shows the host's preview (hooks.preview), so the page loads the preview part with
   *  the flow; without it, a preview hook loads the part on its own. */
  preview?: boolean;
}

/** The presentation of a launch or submit button. Defaults to primary. */
export type FlowActionTone = "primary" | "danger" | "neutral";

/** A flow document, the contract C# writes with CanopyFlow and any host can map. */
export interface FlowDocument {
  kind: "flow";
  version: 1;
  id: string;
  title: string;
  description?: string;
  mode?: "linear" | "free" | "tasks";
  /** Container "dialog" or "drawer" opens the flow from a launch button. */
  layout?: {
    orientation?: "auto" | "horizontal" | "vertical";
    container?: "inline" | "dialog" | "drawer";
    launch?: string;
    launchTone?: FlowActionTone;
    /** Show no launch button: the host opens the dialog or drawer flow with its own control. */
    hideLaunch?: boolean;
    /** Set to false to place the footer after the fields. Stacked steps already do this. */
    stickyFooter?: boolean;
    /** Visually hide the heading of a flow with exactly one declared step. */
    hideSingleStepTitle?: boolean;
    /** Visually hide each step's heading while the rail names the steps; it stays for screen readers and focus. */
    hideStepTitlesWithRail?: boolean;
    /** Visually hide the flow's title. Inline flows only: a dialog or drawer is named by it. */
    hideTitle?: boolean;
  };
  /** Omit optional field marks. Defaults to false. */
  hideOptionalMarks?: boolean;
  density?: "compact" | "normal" | "comfortable";
  timeZone?: "utc" | "local";
  steps: readonly FlowStep[];
  /** Edit mode: the values the flow edits. */
  initial?: Readonly<Record<string, FlowAnswerValue>>;
  /** Edit mode: the fields whose initial value is held, outside the value limits; they show read-only with a Change value button. */
  held?: readonly string[];
  /** Edit mode: the secret fields that already have a stored value. */
  storedSecrets?: readonly string[];
  /** Edit mode: original record cells that already have a stored secret. */
  storedRecordSecrets?: readonly FlowStoredRecordSecret[];
  baseline?: string;
  submit?: { label?: string; tone?: FlowActionTone };
  labels?: Readonly<Record<string, string>>;
  /** The equivalent command the review page shows; variants come from hooks.commands. */
  command?: { name: string; style?: "powershell" | "posix" | "windows"; variants?: readonly { id: string; label: string }[] };
  presets?: readonly FlowPreset[];
  /** Where the draft lives: nowhere (the default), the session, local storage, or hooks.draftStore. */
  draft?: "none" | "session" | "local" | "host";
  /** Whether the page's address names the open step (#flow-id/step-id). */
  deepLinks?: boolean;
  /** Routes on the page's own origin that answer the hooks the host left unset (CanopyX.AspNetCore's MapCanopyFlow). */
  endpoint?: { url: string; routes: readonly ("options" | "fields" | "check" | "validate" | "preview" | "status" | "draft" | "submit")[] };
}

/** The proposal flowSubmit carries: visible answers, secret states, the changes and a JSON patch. Never a secret value. */
export interface FlowSubmission {
  kind: "flowSubmission";
  flow: string;
  version: 1;
  mode: "create" | "edit";
  baseline?: string;
  values: Record<string, FlowAnswerValue>;
  secrets: Record<string, { state: "set" | "keep" | "clear" }>;
  /** Row mappings in current order for visible records fields with secret columns. */
  recordRows?: Record<string, readonly FlowRecordRowMapping[]>;
  changes: { field: string; path?: string; from: FlowAnswerValue; to: FlowValue }[];
  patch: ({ op: "add" | "replace"; path: string; value: FlowValue } | { op: "remove"; path: string })[];
  /** The checks that ran on these answers, as the browser saw them: a claim the server runs again before relying on it. */
  checks?: Record<string, { status: FlowCheckStatus; at: string; revision?: number }>;
  /** For each applicable check-linked consent, the current check revisions the reader accepted. */
  consent?: { confirm?: Record<string, number>; acknowledge?: Record<string, number> };
  /** The equivalent command of these answers; typed secrets read <secret>. */
  command?: string;
  /** The preset the answers started from. */
  preset?: string;
}

/** A check's outcome. */
export type FlowCheckStatus = "pass" | "warning" | "fail";

/** The supported Flow detail and preview tones. */
export type FlowDetailTone = "info" | "success" | "warning" | "danger";

/** A labelled check detail, with an optional tone and previous value. */
export interface FlowCheckDetail<T extends string | number | boolean = string | number | boolean> {
  label: string;
  value: T;
  tone?: FlowDetailTone;
  was?: T;
}

/** What a check answers. */
export interface FlowCheckResult {
  status: FlowCheckStatus;
  message?: string;
  /** Up to 200 detail rows, shown in pages of 25. */
  details?: FlowCheckDetail[];
  fieldErrors?: Record<string, string>;
  cellErrors?: FlowCellError[];
}

/**
 * A host's message for one cell of a records field. The row is the one now at that key (a key written as text also finds a
 * number or duration key) or zero-based position. The field shows "Row n: message" and the records editor marks the cell;
 * a row or column that isn't there leaves the message on the whole field. One message per field, the first one listed.
 */
export interface FlowCellError {
  field: string;
  row: FlowRecordRowAddress;
  column: string;
  message: string;
}

/** A completed check result, with detail values normalized to display text. */
export interface FlowCheckRunResult {
  status: FlowCheckStatus;
  message: string | null;
  details: FlowCheckDetail<string>[];
  at: string;
}

/** A task's state on a task-list flow, as the host sees it. */
export interface FlowStepState { state: "complete" | "needsAction" | "blocked" | "notStarted"; summary?: string; blockers?: string[] }

/** A row of the review page's preview. */
export interface FlowPreviewRow { label: string; value: string | number | boolean; tone?: FlowDetailTone }

/** The review page's preview: rows of what submitting does, or a title, rows and notes. Text only. */
export type FlowPreview = readonly FlowPreviewRow[] | { title?: string; rows?: readonly FlowPreviewRow[]; notes?: readonly string[] };

/** A draft: the answers (never secrets or sensitive fields), the open step, the completed steps, the preset and the baseline. */
export interface FlowDraft {
  kind: "flowDraft";
  version: 1;
  flow: string;
  step: string;
  completed: string[];
  values: Record<string, FlowAnswerValue>;
  saved: string;
  /** Original row addresses kept with a current draft baseline. */
  recordRows?: Record<string, readonly FlowRecordRowMapping[]>;
  baseline?: string;
  preset?: string;
}

/** What an asynchronous hook receives: a signal that a newer request, Cancel, the timeout or destroy aborts. */
export interface FlowHookContext { signal: AbortSignal }

/** What a draft proposal reads. */
export interface FlowProposalOptions {
  /** Only these steps: their visible answers are validated and read, without the flow's own rule, consent, tasks or command.
   *  A check on a later step can read them even while Next or submit waits for it. */
  steps: readonly string[];
}

/** A proposal from the submit event or the draft proposal API. */
export interface FlowSubmitDetail extends Readonly<FlowSubmission> {
  /** Aborted when the proposal retires. Cancellation cannot undo a server write already committed. */
  readonly signal: AbortSignal;
  /** Answers a submission. For a draft proposal, settling the answer only retires the proposal. */
  respondWith(answer: FlowAnswer | Promise<FlowAnswer>): void;
  /** A visible secret's value, once per secret id until the proposal retires. */
  secret(id: string): string | null;
}

/** The host's answer to a proposal. */
export interface FlowAnswer {
  status: "saved" | "accepted" | "error" | "conflict";
  message?: string;
  fieldErrors?: Record<string, string>;
  cellErrors?: FlowCellError[];
  stepErrors?: Record<string, string>;
  /** Saved: rows the result panel shows; once rows get Copy and leave the page with the panel. */
  result?: { label: string; value: string | number | boolean; once?: boolean }[];
  links?: { label: string; href: string }[];
}

/** What a step or flow rule answers: a message, or buckets of messages. */
export type FlowRuleResult = string | null | undefined | { errors?: string[]; warnings?: string[]; fieldErrors?: Record<string, string> };

/** The host's hooks; each runs isolated, and a failure becomes a message in place and an error event. */
export interface FlowHooks {
  validators?: Record<string, (value: FlowAnswerValue, values: Record<string, FlowAnswerValue>) => string | null | undefined | Promise<string | null | undefined>>;
  validateStep?(stepId: string, values: Record<string, FlowAnswerValue>): FlowRuleResult | Promise<FlowRuleResult>;
  validateFlow?(values: Record<string, FlowAnswerValue>): FlowRuleResult | Promise<FlowRuleResult>;
  submit?(detail: FlowSubmitDetail): FlowAnswer | Promise<FlowAnswer>;
  /** The options of a field whose source is "host", or those that match context.search when it is "search". */
  options?(fieldId: string, values: Record<string, FlowAnswerValue>, context: FlowHookContext & { search?: string }): readonly FlowOption[] | Promise<readonly FlowOption[]>;
  /** The fields of a host section: at most 64, of the plain types, without path, source or dependsOn. */
  fields?(sectionId: string, values: Record<string, FlowAnswerValue>, context: FlowHookContext): readonly FlowField[] | Promise<readonly FlowField[]>;
  /** Runs a check. The context lists typed record secret ids, and secret(id) reads each named secret once. */
  check?(checkId: string, values: Record<string, FlowAnswerValue>, context: FlowHookContext & {
    secret(id: string): string | null;
    recordSecrets?: readonly string[];
    recordSecretStates?: Readonly<Record<string, { state: "set" | "keep" | "clear" }>>;
    recordRows?: Readonly<Record<string, readonly FlowRecordRowMapping[]>>;
    baseline?: string | null;
  }): FlowCheckResult | Promise<FlowCheckResult>;
  /** The review page's preview of what submitting does. */
  preview?(values: Record<string, FlowAnswerValue>, context: FlowHookContext): FlowPreview | Promise<FlowPreview>;
  /** A task list's step states, by step id. */
  status?(values: Record<string, FlowAnswerValue>, context: FlowHookContext): Record<string, FlowStepState> | Promise<Record<string, FlowStepState>>;
  /** The command's variants, by variant id: each writes the command line of the answers. */
  commands?: Record<string, (values: Record<string, FlowAnswerValue>) => string | Promise<string>>;
  /** The store of draft "host". */
  draftStore?: { load(flowId: string): FlowDraft | null | Promise<FlowDraft | null>; save(flowId: string, draft: FlowDraft): void | Promise<void>; clear(flowId: string): void | Promise<void> };
  /** Presets the host keeps; save adds "Save as preset". */
  presetStore?: { list(flowId: string): readonly FlowPreset[] | Promise<readonly FlowPreset[]>; save?(flowId: string, preset: FlowPreset): void | Promise<void> };
  /** Grid or tree options of a pick step's view, by step id, such as a remote data source. */
  pickers?: Record<string, Readonly<Record<string, unknown>>>;
}

/** Options of createFlow and CanopyX.configure for a flow fragment. */
export interface FlowOptions {
  flow: FlowDocument;
  /** Starting answers on top of the defaults or the edited values. */
  values?: Record<string, FlowAnswerValue>;
  labels?: Record<string, string>;
  hooks?: FlowHooks;
  /** Editors for custom fields, as grid editing's (docs/editing.md#custom-editors). */
  editors?: CanopyPlugin["editors"];
  onReady?(detail: { flow: string; step: string }): void;
  onStepChange?(detail: { from: string; to: string }): void;
  /** For a secret, only its field, the source and what a submission would say about it (state), never its value. */
  onValueChange?(detail: { field: string; value?: FlowAnswerValue; previous?: FlowAnswerValue; source: string; state?: "set" | "keep" | "clear" | null }): void;
  onSubmit?(detail: FlowSubmitDetail): FlowAnswer | Promise<FlowAnswer> | void;
  onSubmitted?(answer: FlowAnswer): void;
  onReload?(detail: { baseline: string | null }): void;
  onCheck?(detail: { check: string; result: FlowCheckRunResult }): void;
  /** A dialog or drawer flow closes with answers; false (or cancelling flowLeaving) keeps it open. */
  onLeaving?(detail: { reason: "close" }): boolean | void;
  /** Deep links: a step's fragment, in place of "flow-id/step-id". */
  formatLink?(stepId: string): string | null;
  /** Deep links: the step a fragment names, or null. */
  parseLink?(fragment: string): string | null;
  /** How long an asynchronous hook may take, in milliseconds: 100 to 600000, default 30000. */
  timeout?: number;
  /** Headers an endpoint's requests carry, such as an antiforgery token. */
  headers?: Record<string, string>;
}

/** A validation result: the errors and warnings of a step or the whole flow. */
export interface FlowValidationResult {
  valid: boolean;
  errors: { field?: string; step?: string; message: string }[];
  warnings: { step?: string; message: string }[];
}

/** A flow's state: the current step, the answers (never secrets) and the completed steps. */
export interface FlowState { step: string; values: Record<string, FlowAnswerValue>; completed: string[] }

/**
 * The flow's API. Async methods wait for ready; synchronous methods throw a not-ready error until the implementation loads.
 * After destroy, synchronous calls throw a destroyed error and async calls reject with it. Calls still waiting for ready also reject.
 */
export interface FlowApi {
  readonly element: HTMLElement;
  readonly flow: FlowDocument;
  /** Resolves after the first step is painted; rejects on mount failure or destruction before readiness. */
  readonly ready: Promise<FlowApi>;
  next(): Promise<boolean>;
  back(): Promise<boolean>;
  goTo(stepId: string): Promise<boolean>;
  getStep(): string;
  getValues(): Record<string, FlowAnswerValue>;
  setValues(values: Record<string, FlowAnswerValue>): void;
  getState(): FlowState;
  setState(state: Partial<FlowState>): Promise<boolean>;
  isDirty(): boolean;
  reset(): boolean;
  validate(stepId?: string): Promise<FlowValidationResult>;
  /** With a cell, the message belongs to that cell of a records field, as in an answer's cellErrors. */
  setFieldError(fieldId: string, message: string | null, cell?: { row: FlowRecordRowAddress; column: string }): void;
  /** Validates without recording errors or submitting. Invalid or unavailable proposals resolve with null.
   *  A draft proposal retires on timeout, changes to answers or required checks, replacement, submission, reset or destruction. */
  proposal(options?: FlowProposalOptions): Promise<FlowSubmitDetail | null>;
  submit(): Promise<FlowAnswer | null>;
  setProgress(progress: { done?: number; total?: number; message?: string }): boolean;
  complete(answer: FlowAnswer): boolean;
  /** Runs a check now; resolves with its result as the flow keeps it (field messages show in place), or null when it was cancelled.
   *  Rejects for a check the flow does not have. */
  runCheck(checkId: string): Promise<FlowCheckRunResult | null>;
  /** Marks selected checks (all when omitted) stale after an external dependency changes. Cancels runs and ignores late answers without changing field values or dirty state. */
  invalidateChecks(checkIds?: readonly string[]): void;
  /** Loads a host-option field's options again. Rejects for any other field. */
  refreshOptions(fieldId: string): Promise<void>;
  /** Sets a task's state as the host sees it; null returns it to what the answers say. Throws for a flow that is no task list. */
  setStepState(stepId: string, state: FlowStepState | null): void;
  /** Saves the draft now; resolves with whether it was saved (false for a flow without a draft store). */
  saveDraft(): Promise<boolean>;
  /** Starts from a preset, or from the plain start with null. Rejects for a preset the flow does not have. */
  setPreset(presetId: string | null): Promise<void>;
  /** Opens a dialog or drawer flow. Pass the control to focus on close when it may not have focus on open.
   *  Returns true once the container is open and false for an inline flow. */
  open(options?: { returnFocus?: HTMLElement }): boolean;
  /** Dialog and drawer flows: closes the container, asking first when answers would be lost; false when it stays open. */
  close(): boolean;
  /** Releases the flow and its host's mount state, even before ready or after mount failure. Repeated calls do nothing. */
  destroy(): void;
}

/** Creates a flow in a host element; the forms and flow parts load on first use. */
export declare function createFlow(host: HTMLElement, options: FlowOptions): FlowApi;
/** Registers options for a flow fragment before it mounts; returns a disposer. */
export declare function configure(flowId: string, options: Partial<Omit<FlowOptions, "flow">>): () => void;
export declare function unconfigure(flowId: string): boolean;
/** Mounts the flow fragments under root, or root itself. */
export declare function mount(root?: ParentNode): FlowApi[];
/** Registers a plugin's editors for the flows created afterwards; returns a disposer. */
export declare function use(plugin: Pick<CanopyPlugin, "name" | "editors">): () => void;
export declare function registerPart(name: string, part: { version: string; requires?: string[]; install(context: object): void }): void;
export declare function setNonce(nonce: string): void;
export { readConfig, setPartLoader, setPdfFonts } from "./index.js";
import type { readConfig, setPartLoader, setPdfFonts } from "./index.js";
declare const CanopyX: Readonly<UiApi & { createFlow: typeof createFlow; configure: typeof configure; unconfigure: typeof unconfigure; mount: typeof mount;
  readConfig: typeof readConfig; use: typeof use; registerPart: typeof registerPart; setNonce: typeof setNonce; setPartLoader: typeof setPartLoader; setPdfFonts: typeof setPdfFonts }>;
export default CanopyX;
