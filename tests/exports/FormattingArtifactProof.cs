using System.Text.Json;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using DocumentFormat.OpenXml.Validation;
using X14 = DocumentFormat.OpenXml.Office2010.Excel;

/// <summary>Checks the conditional formatting an exported grid's rules became, on workbooks of any column layout.</summary>
internal static class FormattingArtifactProof {
    internal static object Validate(string file, JsonElement contract) {
        static void Require(bool condition, string message) { if (!condition) throw new InvalidDataException(message); }
        using var document = SpreadsheetDocument.Open(file, false);
        var errors = new OpenXmlValidator().Validate(document).ToArray();
        Require(errors.Length == 0, string.Join("; ", errors.Select(error => error.Description)));
        var workbook = document.WorkbookPart!;
        var part = (WorksheetPart)workbook.GetPartById(workbook.Workbook!.Sheets!.Elements<Sheet>().First().Id!);
        var sheet = part.Worksheet!;
        var rules = sheet.Descendants<ConditionalFormattingRule>().ToArray();
        Require(rules.Length > 0 == contract.GetProperty("formatting").GetProperty("native").GetBoolean(), "The native rules differ from the export request.");
        Require(rules.Select(rule => rule.Priority!.Value).Distinct().Count() == rules.Length, "Two rules share a priority.");
        int styles = workbook.WorkbookStylesPart!.Stylesheet!.DifferentialFormats?.Elements<DifferentialFormat>().Count() ?? 0;
        foreach (var rule in rules) {
            Require(rule.FormatId == null || rule.FormatId.Value < styles, "A rule names a style the workbook lacks.");
            Require(rule.Type!.Value != ConditionalFormatValues.Expression || rule.FormatId != null || rule.StopIfTrue?.Value == true, "A condition neither paints nor stops.");
        }
        // Excel 2007 reads the plain bar and later versions the extended one; both must describe the same cells.
        var extended = sheet.Descendants<X14.ConditionalFormatting>().ToDictionary(
            item => item.Descendants<X14.ConditionalFormattingRule>().Single().Id!.Value!, item => item);
        var bars = rules.Where(rule => rule.Type!.Value == ConditionalFormatValues.DataBar).ToArray();
        Require(bars.Length == extended.Count, "A data bar lost its extended form.");
        foreach (var bar in bars) {
            var match = extended[bar.Descendants<X14.Id>().Single().Text];
            Require(match.Descendants<DocumentFormat.OpenXml.Office.Excel.ReferenceSequence>().Single().Text == ((ConditionalFormatting)bar.Parent!).SequenceOfReferences!.InnerText,
                "The two forms of a data bar cover different cells.");
            Require(match.Descendants<X14.DataBar>().Single().Gradient?.Value == false, "A data bar is not solid.");
        }
        return new { file = Path.GetFileName(file), mode = "formatting", rules = rules.Length, bars = bars.Length, styles, schemaErrors = errors.Length };
    }
}
