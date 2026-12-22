# Property sheets

A property sheet lists settings in named sections: the value in use, its default and where the value came from. It suits
configuration in use, effective policies and the attributes of a selected object. `CanopyPropertySheet` is a read-only C#
model, and `ToView()` maps it to an ordinary flat grid with search, copy, export and the
[record panel](record-panel.md).

The host supplies every fact. CanopyX does not work out which source wins, compare a value with its default or read .NET
objects by reflection.

## Declare a sheet

```csharp
var sheet = new CanopyPropertySheet("settings", "Settings in use");

var mail = new CanopySheetSection("mail", "Mail delivery");
mail.Properties.Add(new CanopySheetProperty("Mail.Host", "Server", "smtp.contoso.com") {
    State = CanopySheetState.Set,
    Default = "localhost",
    Source = new CanopyCell("Configuration file") { Href = "https://example.com/configuration" },
    Description = "The relay that accepts outgoing mail.",
    Fields = { new CanopyCellField("Activation", "Service restart") }
});
mail.Properties.Add(new CanopySheetProperty("Mail.Port", "Port", 25) { State = CanopySheetState.Default, Default = 25 });
mail.Properties.Add(CanopySheetProperty.Secret("Mail.Password", "Password", stored: true));
sheet.Sections.Add(mail);

CanopyDataGridView view = sheet.ToView();
```

Sections and properties keep the order of the model. Property ids are unique in the whole sheet and become row ids, so
links and [dataset comparison](dataset-compare.md) survive a renamed label. A sheet holds up to 512 sections with
properties. Empty sections are not shown.

## State and source

| `State` | What the source column shows |
| --- | --- |
| `Unknown` (default) | The source, if any, and no state |
| `Default` | "Default", with a muted value |
| `Inherited` | The source and an "Inherited" badge |
| `Set` | The source and a "Set" badge |

Without a source, the state's word stands alone. A value equal to its default can still have been set on purpose, so an
unknown state stays unknown. The "Set here" filter keeps the properties whose state is `Set`.

## Values

- Numbers and dates become text, because one column holds every type. A cell's display text is kept: `new CanopyCell(90) { Text = "90 days" }`.
- A null reference means there is no value and shows `—`. A cell holding null shows `null`, and empty text shows `""`.
- Names and values wrap up to 12 lines. The record panel shows them in full.
- The default and source columns are left out when no property has one.

## Secrets

`CanopySheetProperty.Secret` takes no value and rejects a default. The sheet shows "Stored" or "Not stored" everywhere,
including exports. Text the host puts in a secret's source, description or fields is shown as given.

## Adjust the grid

`ToView()` returns a new grid each time. Its column ids are constants, such as `CanopyPropertySheet.ValueColumn`:

```csharp
view.GetColumn(CanopyPropertySheet.SourceColumn).ResponsivePriority = 3;
```

The section and state columns are hidden, and exports include them. Set `sheet.Labels` before calling `ToView()` to
change the language or the wording; the Polish, German, Spanish, French and Italian packs cover the sheet.

## In a record panel or beside a tree

`CanopyCell.Sheet(sheet)` puts a sheet in a record field, so a drawer or the [details beside a tree](tree-details.md) shows
the settings of the selected item: each setting's name and description beside its value, and the default, source and further
facts below the value. `ToRecords()` returns the same sheet as a `CanopyRecordList` for a host that answers record details.

## Email and print

`CanopyStaticHtml.RenderGrid(sheet.ToView())` writes the sections and rows as a script-free table with inline styles. The
browser's Print writes the same sections, including collapsed ones, up to the grid's `PrintRows`.

The examples are `property-sheet.html`, `property-sheet-dark.html` and `property-sheet-static.html`.
