using System.Text;
using CanopyX.Html;
using CanopyX.Rendering;

namespace CanopyX.Examples;

/// <summary>Settings in use for an invented relay service: values, defaults, sources and stored secrets the host supplies.</summary>
internal static class PropertySheetExample {
    internal static void Write(string output) {
        foreach (var theme in new[] { ThemeMode.Light, ThemeMode.Dark }) {
            Create().ToView().Save(Path.Combine(output, "property-sheet" + (theme == ThemeMode.Dark ? "-dark" : string.Empty) + ".html"),
                new CanopyHtmlOptions { Title = "Settings in use", Theme = theme, Height = "820px" });
        }
        var html = CanopyStaticHtml.RenderGrid(Create().ToView());
        File.WriteAllText(Path.Combine(output, "property-sheet-static.html"),
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Settings in use</title></head><body>" + html + "</body></html>",
            new UTF8Encoding(false));
    }

    internal static CanopyPropertySheet Create() {
        var file = new CanopyCell("Configuration file") { Href = "https://example.com/relay/configuration" };
        var sheet = new CanopyPropertySheet("settings-in-use", "Settings in use");
        sheet.Sections.Add(new CanopySheetSection("service", "Service") {
            Properties = {
                new CanopySheetProperty("Service.Name", "Service name", "Contoso Relay") {
                    State = CanopySheetState.Set, Source = file, Default = "Relay", Description = "The name shown in logs and notifications."
                },
                new CanopySheetProperty("Service.Endpoint", "Management address", "https://relay.contoso.com:8443/management/api") {
                    State = CanopySheetState.Set, Source = file, Default = "https://localhost:8443/",
                    Description = "Where administrators and monitoring reach the service.", Fields = { new CanopyCellField("Activation", "Service restart"), new CanopyCellField("Risk", "High") }
                },
                new CanopySheetProperty("Service.Started", "Configuration loaded", new DateTime(2026, 3, 20, 7, 45, 0, DateTimeKind.Utc))
            }
        });
        sheet.Sections.Add(new CanopySheetSection("mail", "Mail delivery") {
            Properties = {
                new CanopySheetProperty("Mail.Host", "Server", "smtp.contoso.com") { State = CanopySheetState.Set, Source = file, Default = "localhost" },
                new CanopySheetProperty("Mail.Port", "Port", 25) { State = CanopySheetState.Default, Default = 25 },
                new CanopySheetProperty("Mail.Tls", "Require TLS", true) {
                    State = CanopySheetState.Set, Source = "Environment variable", Default = true,
                    Description = "Set on purpose, although it equals the default."
                },
                new CanopySheetProperty("Mail.Domains", "Domains accepted without authentication from the internal network and the perimeter",
                    CanopyCell.List("contoso.com", "fabrikam.com", "northwindtraders.com")) { State = CanopySheetState.Inherited, Source = "Site: Warsaw" },
                Secret("Mail.Password", "Password", true, file),
                Secret("Mail.ClientKey", "Client certificate key", false, null)
            }
        });
        sheet.Sections.Add(new CanopySheetSection("retention", "History") {
            Properties = {
                new CanopySheetProperty("History.Days", "Keep history", new CanopyCell(90) { Text = "90 days" }) {
                    State = CanopySheetState.Inherited, Source = "Site: Warsaw", Default = new CanopyCell(30) { Text = "30 days" }
                },
                new CanopySheetProperty("History.Archive", "Archive folder", string.Empty) { State = CanopySheetState.Default, Default = string.Empty },
                new CanopySheetProperty("History.Compress", "Compress archives", false) { State = CanopySheetState.Default, Default = false },
                new CanopySheetProperty("History.Limit", "Size limit", new CanopyCell()) { State = CanopySheetState.Default, Default = new CanopyCell() }
            }
        });
        return sheet;
    }

    private static CanopySheetProperty Secret(string id, string label, bool stored, CanopyCell? source) {
        var secret = CanopySheetProperty.Secret(id, label, stored);
        secret.Source = source;
        secret.State = stored ? CanopySheetState.Set : CanopySheetState.Unknown;
        return secret;
    }
}
