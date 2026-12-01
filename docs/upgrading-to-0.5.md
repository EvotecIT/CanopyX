# Upgrading from 0.4 to 0.5

CanopyX 0.5 freezes the public .NET API ahead of 1.0. It removes duplicate ways of doing the same thing, replaces CanopyX's
own tone, theme and icon types with the vocabulary shared with ChartForgeX, ConsoleMonster and HtmlForgeX, and makes tones
and the theme the only styling input from .NET. There is no compatibility layer, so most upgrades are a short round of
renames that the compiler finds for you. The `canopyx/2` wire format does not change, and the browser API only gains members.

This page lists every type and member of `CanopyX`, `CanopyX.Html` and `CanopyX.Data` 0.4.7 that 0.5 removes or renames,
with its replacement. `CanopyX.AspNetCore` has no breaking changes. The [changelog](../CHANGELOG.md) lists everything else
that 0.5 adds and fixes.

## Before you start

- **Move to .NET 10 for the modern build.** The .NET 8 target is gone: `CanopyX`, `CanopyX.Html` and `CanopyX.Data` target .NET Framework 4.7.2, .NET Standard 2.0 and .NET 10, and `CanopyX.AspNetCore` requires .NET 10. A .NET 8 or .NET 9 project that uses `CanopyX.AspNetCore` has to move to .NET 10. Other .NET 8 or .NET 9 projects keep working on the .NET Standard 2.0 build, which has no native `DateOnly` conversion and leaves reference nullability in the queryable writer to the host; move them to .NET 10 to keep both ([supported toolchains](versioning.md#supported-toolchains)).
- **Rebuild everything that references CanopyX.** Fluent methods are now generated extension methods in `<Type>Fluent`
  classes (for example `CanopyFlowFieldFluent`) instead of instance methods, so calls such as `f.Help("…")` compile
  unchanged but assemblies built against 0.4 no longer bind. A library that wraps CanopyX needs a release built against 0.5.
- **Regenerate saved single-file pages and fragments.** Single-file output now carries each lazy part as its own `<script>`
  and an inert `<style media="not all">` template, so a strict Content Security Policy can allow them without
  `'unsafe-inline'`. Inline pages still need the response's nonce in `CanopyHtmlOptions.Nonce` (null by default), or pages
  with external assets, which a `script-src 'self'; style-src 'self'` policy allows ([security](security.md)). The 0.5 runtime no
  longer reads the `application/x-canopyx-<name>` blocks in which 0.4 carried lazy parts; the `application/x-canopyx-rows`
  scripts that carry compact grid and dataset rows are unchanged. Bundles and pages with external assets only need
  the 0.5 asset files.
- **Serve the new part files.** Hosts that serve the runtime by file name also serve `canopyx-officeimo.js` (the Office
  writers require it), `canopyx-pdf-fonts.js`, `canopyx-presets.js` and `.css`, `canopyx-cell-formats.js`,
  `canopyx-datasets.js` and `canopyx-facet-response.js`. In the npm package they are `@evotecit/canopyx/officeimo.js`,
  `pdf-fonts.js`, `presets.js`, `presets.css`, `cell-formats.js`, `datasets.js` and `facet-response.js`. Hosts that use
  `CanopyHtmlAssets.WriteTo`, `GetRequiredParts` or `GetParts` get them already.

## Shared vocabulary: Tone, ThemeMode and Icon

The shared types live in the `CanopyX` namespace.

| 0.4.7 | 0.5 |
| --- | --- |
| `CanopyX.CanopyTone` | `CanopyX.Tone` (same members, plus `Parse` and `TryParse`) |
| `CanopyTone.IsBuiltIn` | `!tone.IsNamed` for a set tone |
| `CanopyTone.MaxNameLength` | removed; an invalid name is refused when the view is written |
| `CanopyX.Html.CanopyTheme` | `CanopyX.ThemeMode` (`Auto`, `Light`, `Dark`); `CanopyHtmlOptions.Theme` keeps its name |
| `CanopyX.Data.CanopyFlowTone` | `CanopyX.Tone` (`Tone.Neutral`, `Info`, `Success`, `Warning`, `Danger`) |
| `CanopyRowActionTone` | `Tone.Neutral`, `Tone.Danger`, or `CanopyRowAction.PrimaryTone` for the accent |
| `CanopyRowActionIcon`, `CanopyChangeActionIcon` | `Icon` values listed in `CanopyActionIcons` (`Check`, `Copy`, `Retry`, …) |
| `string` icon keys: `CanopyNode.Icon`, the keys of `CanopyTreeView.Icons`, `Icon` on accordion items, tabs, menu items and select options | `Icon` (`Icon.Named("folder")`) |
| `CanopyFormatIcons.Check` and the other constants (`string`) | static `Icon` properties with the same names |

Behaviour that changes with the types:

- `Tone.None.Name` is `"none"`; `CanopyTone.None.Name` was `null`. Tone names are lower-cased.
- `Tone.Named` accepts any name. A name the protocol cannot carry (not a lowercase letter followed by letters, digits and
  hyphens, at most 32 characters, or ending in `-bg`) fails when the view is written.
- Icon keys are compared and written in lower case.

```csharp
// 0.4.7
cell.Tone = CanopyTone.Danger;
options.Theme = CanopyTheme.Dark;
node.Icon = "folder";
tree.Icons["folder"] = "<svg>…</svg>";
grid.RowActions.Add(new CanopyRowAction("retry", "Retry", CanopyRowActionIcon.Retry) { Tone = CanopyRowActionTone.Primary });
preview.Row("Mailbox", "Moved", CanopyFlowTone.Success);

// 0.5
cell.Tone = Tone.Danger;
options.Theme = ThemeMode.Dark;
node.Icon = Icon.Named("folder");
tree.Icons[Icon.Named("folder")] = "<svg>…</svg>";
grid.RowActions.Action(new CanopyRowAction("retry", "Retry", CanopyActionIcons.Retry) { Tone = CanopyRowAction.PrimaryTone });
preview.Row("Mailbox", "Moved", Tone.Success);
```

### Using CanopyX next to HtmlForgeX

HtmlForgeX generates the same vocabulary in its own namespace, so a file with both `using CanopyX;` and `using HtmlForgeX;`
gets an ambiguous reference error (CS0104) for `Tone`, `Icon` and `ThemeMode`. Alias the one the file uses most, and qualify
the other:

```csharp
using CanopyX;
using HtmlForgeX;
using Tone = CanopyX.Tone;
using Icon = CanopyX.Icon;

cell.Tone = Tone.Warning;            // CanopyX
badge.Tone = HtmlForgeX.Tone.Info;   // HtmlForgeX
```

## Writing pages and bundles

`CanopyHtmlExtensions` has one output vocabulary for every view (tree, grid, typed grid, calendar, change list, flow, matrix,
propagation and text diff):

| 0.4.7 | 0.5 |
| --- | --- |
| `ToHtmlPage(...)` | `ToHtml(...)` |
| `SaveHtmlPage(path, ...)` | `Save(path, ...)` |
| `SaveHtmlBundle(directory, ...)` (grids and trees) | `SaveBundle(directory, ...)` (grids and trees only) |
| `ToHtmlFragment(...)` | unchanged |

```csharp
// 0.4.7
grid.SaveHtmlPage("inventory.html");
tree.SaveHtmlBundle("report");

// 0.5
grid.Save("inventory.html");
tree.SaveBundle("report");
```

## Guided flows

Flow models keep the names of their fluent methods and name their properties after them. Method calls such as
`f.Help("…").Path("mail.host")` read as before; code that reads or sets the properties changes.

| Type | 0.4.7 property | 0.5 property |
| --- | --- | --- |
| `CanopyFlowField` | `HelpText`, `PlaceholderText`, `DefaultValue`, `Condition` | `Help`, `Placeholder`, `Default`, `When` |
| `CanopyFlowField` | `ParameterName`, `ConfigPath`, `NumberStep`, `RatingScale` | `Parameter`, `Path`, `Step`, `Scale` |
| `CanopyFlowField` | `TextFormat`, `InputMask`, `RowCount`, `ListItemPattern` | `Format`, `Mask`, `Rows`, `ItemPattern` |
| `CanopyFlowField` | `KeepsWhenBlank`, `ShowsReveal`, `DurationUnits` | `KeepWhenBlank` (`bool?`), `Reveal`, `Units` |
| `CanopyFlowStep` | `Condition`, `GroupLabel`, `DeclarationText`, `ShowChangesOnly` | `When`, `Group`, `Declaration`, `ChangesOnly` (`bool?`) |
| `CanopyFlowSection` | `Condition` | `When` |

Duplicate methods are gone:

| 0.4.7 | 0.5 |
| --- | --- |
| `Describe(text)` on steps, sections and checks | `Description(text)` |
| `CanopyFlowField.Items(rule)` | `ItemRule(rule)` |
| `CanopyFlowField.DependsOn(params ids)` | `DependsOn(id)` once per field |
| `CanopyFlowField.Units(params units)` | `Unit(unit)` once per unit |
| `CanopyFlowCheck.Fields(params ids)` | `Field(id)` once per field |
| `CanopyFlowSection.FromHost(params ids)` | `FromHost().DependsOn(id)` |
| `CanopyFlowPicker.Label(columnId)` | `LabelColumn(columnId)` |
| `CanopyFlowStep.Preview()` | `ShowsPreview()` |
| `CanopyFlowRecordColumn.Required()` | the generated `Required()` (takes an optional `bool`) |
| `CanopyFlow.UseEndpoint(url, routes)` | `Endpoint(new CanopyFlowEndpoint(url, routes))` |

`Half()`, `Cards()`, `AsList()`, `NoReveal()`, `FromHost()`, `RequirePass()`, `RequireRun()` and `NoTray()` remain as
generated presets.

```csharp
// 0.4.7
step.Describe("Where the mail goes.")
    .Text("host", "Server", f => f.Required().Help("mail.example.com").DependsOn("region", "site"));
review.Check("reach", "Reach the server", c => c.Fields("host", "port").RequirePass());
flow.UseEndpoint("/flows/mail", routes);
if (field.HelpText is null) field.HelpText = "Optional";

// 0.5
step.Description("Where the mail goes.")
    .Text("host", "Server", f => f.Required().Help("mail.example.com").DependsOn("region").DependsOn("site"));
review.Check("reach", "Reach the server", c => c.Field("host").Field("port").RequirePass());
flow.Endpoint(new CanopyFlowEndpoint("/flows/mail", routes));
if (field.Help is null) field.Help = "Optional";
```

In `CanopyX.Data`, `CanopyFlowAnswer.AddLink` and `AddResult` are `Link` and `Result`, and the list they fill is `Results`
(was `Result`):

```csharp
// 0.4.7
return CanopyFlowAnswer.Saved("Mail settings saved.").AddResult("Server", host).AddLink("Open the log", "/log");

// 0.5
return CanopyFlowAnswer.Saved("Mail settings saved.").Result("Server", host).Link("Open the log", "/log");
```

## Children named by their noun

| 0.4.7 | 0.5 |
| --- | --- |
| `CanopyTableDetail.AddColumns(...)`, `AddRow(...)` | `Column(...)`, `Row(...)` |
| `CanopyPropertiesDetail.Add(name, value)` | `Item(name, value)` |
| `CanopyFacetPanel.Add(column, kind)` | `Facet(column, kind)` |
| `CanopyCalendarCapacity.Add(at, tone)` | `Threshold(at, tone)` |
| `CanopyTextDiff.AddLines(lines)` | `Lines(lines)` |
| `CanopyRowActions.Add(action)` | `Action(action)` |

```csharp
// 0.4.7
new CanopyTableDetail("Members").AddColumns("Name", "Role").AddRow("Ada", "Owner");

// 0.5
new CanopyTableDetail("Members").Column("Name", "Role").Row("Ada", "Owner");
```

## Styling: tones and the theme only

.NET no longer passes class names, CSS or colours to the page. Use a tone, and theme the page through the shared design roles
([theming](architecture.md#theming)).

| 0.4.7 | 0.5 |
| --- | --- |
| `ClassName` on `CanopyColumn`, `CanopyGridColumnDefaults`, `CanopyGridRow`, `CanopyNode` and `CanopyFormatStyle` | removed; use `Tone` |
| `CanopyGridHighlightRule(condition, tone, className, target)` | `CanopyGridHighlightRule(condition, tone, target)`; the tone is required |
| `CanopyFormatStyle.Css` | removed; use `Tone`, `DataBar` or a colour scale |
| `Color`, `BackgroundColor`, `TextColor` on `CanopyCalendarEvent` | `CanopyCalendarEvent.Tone` |
| `Color`, `BackgroundColor`, `TextColor` on `CanopyCalendar` (the field to read) and `CanopyCalendar<T>` (the member) | `CanopyCalendar.Tone`, or `CanopyCalendar<T>.Tone(x => x.ToneName)` |
| `CanopyCalendarSource.Color` | `CanopyCalendarSource.Tone` |
| `CanopySignatureOptions.Ink`, `Background` | removed |
| `Variant` on the options of every UI builder (accordion, carousel, dialog, drawer, gallery, menu, popover, rating, select, stepper, tabs, toasts, tooltip) | removed |
| `CanopyColumn.Alignment` and `CanopyGridColumnDefaults.Alignment` (`string`) | `CanopyColumnAlignment?` (`Start`, `Center`, `End`) |
| `CanopyStaticHtmlOptions.ToneColors` keyed by `CanopyTone` | keyed by `Tone` |

Members that held characters such as an emoji are now named `Mark`, and `Icon` means an icon key everywhere:

| 0.4.7 | 0.5 |
| --- | --- |
| `CanopyFormatStyle.Icon`, `CanopyFormatBand.Icon` (`string`, up to four characters of your own) | `Mark`; `Icon` now takes a `CanopyFormatIcons` value |
| `CanopyFormatStyle.Highlight(tone, string icon)` | `Highlight(tone, Icon icon)` |
| `CanopyCalendarSource.Icon`, `CanopyCalendarFace.Icon` | `Mark` |
| `CanopyGridPresenter.WithIcons(map)`, `Icons` | `WithMarks(map)`, `Marks` |

```csharp
var failed = new CanopyGridFilter("status", CanopyGridFilterOperator.Equal, "Failed");
var slow = CanopyFormatCondition.Where("latency", CanopyFormatOperator.GreaterThan, 500);

// 0.4.7
column.ClassName = "numeric";
column.Alignment = "end";
view.HighlightRules.Add(new CanopyGridHighlightRule(failed, CanopyTone.Danger, "failed-row"));
view.FormatRules.Add(CanopyFormatRule.ForRow("slow", CanopyFormatStyle.Highlight(CanopyTone.Warning, CanopyFormatIcons.Warning), slow));
calendarEvent.BackgroundColor = "#fde68a";

// 0.5
column.Alignment = CanopyColumnAlignment.End;
view.HighlightRules.Add(new CanopyGridHighlightRule(failed, Tone.Danger));
view.FormatRules.Add(CanopyFormatRule.ForRow("slow", CanopyFormatStyle.Highlight(Tone.Warning, CanopyFormatIcons.Warning), slow));
calendarEvent.Tone = Tone.Warning;
```

JavaScript documents still read `className`, `css` and the colour fields within `canopyx/2`, so pages and hosts that build
documents in the browser keep working.

## Every other member whose type changed

These keep their names; only `CanopyTone` becomes `Tone` (or a `string` icon becomes `Icon`) in the signature:
`CanopyBadge`, `CanopyCell.Tone`, `CanopyCellPeriod`, `CanopyCalendarDayNote`, `CanopyCalendarEvent`, `CanopyCalendarMerge`,
`CanopyCalendarRange`, `CanopyCalendarThreshold`, `CanopyChangeFact`, `CanopyChangeFlag`, `CanopyChangeNote`,
`CanopyChangeItem.Fact` and `Flag`, `CanopyChangeList.Action` and `CanopyChangeAction.Icon`, `CanopyColumn.ValueTones`,
`CanopyFormatBand`, `CanopyFormatColorScale.TwoColor` and `ThreeColor`, `CanopyFormatDataBar`, `CanopyFormatScaleStop`,
`CanopyFormatStyle.DataBar`, `CanopyGridPresenter.Enum`, `State`, `Log`, `Tones`, `QuietTones` and `WithQuietTones`,
`CanopyGridRow.Tone`, `CanopyGridThreshold`, `CanopyMatrix.State`, `CanopyMatrixState`, `CanopyNumericToneRule`,
`CanopyRecordEvent.Tone`, `CanopySelectOption.BadgeTone` and `Icon`, `CanopyToast.Tone`, `CanopyFlowPreview.Row`,
`CanopyFlowPreviewRow` and `CanopyRecordTimelineMap<TChild>.Kind`.

## Behaviour that changes without a compile error

- **PDF fonts.** PDF exports embed Archivo Regular and Bold by default, so text such as "Łódź" exports without setup.
  Single-file pages whose views declare PDF export carry the `pdf-fonts` part. Host `pdfFonts`, `CanopyDataGridView.PdfFonts`
  and `CanopyHtmlDocument` fonts replace the default faces.
- **Office exports** write the columns the column chooser shows, carry cell tones and badges, and stop above 20,000 rows for
  PDF with the translated `GridExportPdfTooLarge` message, which points readers to the Excel workbook.
- **Density.** A view's declared density wins over the page's `data-hfx-density`. Views left at `default` still follow the
  page.
- **Overlays.** A close or cancel button closes only the nearest overlay, Escape goes to the menu, picker or modal dialog the
  reader is using first, and a CanopyX view inside a dialog or drawer no longer closes it from its own `data-cx-action`
  buttons.
- **Stable ids.** Lightboxes, selects, ratings, matrix details and change lists without an id derive one from page order
  instead of `Math.random()`, so the same page renders the same markup on every load.

## The browser API

No member of the TypeScript declarations was removed or renamed between 0.4.7 and 0.5 (`api/canopyx.d.ts.txt`). New options
are optional, and existing union types only gain values. A page that loads a larger entry point after a smaller one now gets
the larger API on `window.CanopyX`, so code that waits for `CanopyX.mount` on a page that first loaded `canopyx-ui.js` works.

```javascript
const tabs = CanopyX.tabs("#report-tabs");
tabs.setBadge("errors", 3);            // 0.4.7 and 0.5
tabs.setBadge("errors", 3, "danger");  // 0.5 adds an optional tone
```
