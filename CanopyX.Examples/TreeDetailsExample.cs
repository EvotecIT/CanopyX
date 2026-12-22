using System.Text;
using CanopyX.Html;
using CanopyX.Rendering;

namespace CanopyX.Examples;

/// <summary>An invented messaging estate: select a site, server or service in the tree and read its settings beside it.</summary>
internal static class TreeDetailsExample {
    internal static void Write(string output) {
        foreach (var theme in new[] { ThemeMode.Light, ThemeMode.Dark }) {
            Create().Save(Path.Combine(output, "tree-details" + (theme == ThemeMode.Dark ? "-dark" : string.Empty) + ".html"),
                new CanopyHtmlOptions { Title = "Messaging servers", Theme = theme, Height = "760px" });
        }
        var html = CanopyStaticHtml.Render(Create());
        File.WriteAllText(Path.Combine(output, "tree-details-static.html"),
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Messaging servers</title></head><body>" + html + "</body></html>",
            new UTF8Encoding(false));
    }

    internal static CanopyTreeView Create() {
        var view = new CanopyTreeView("messaging", "Messaging servers") {
            Selection = CanopySelectionMode.Single,
            Search = new CanopySearchOptions { Placeholder = "Find a server or service" },
            StateKey = "messaging",
            DeepLink = true,
            Details = new CanopyTreeDetails { Label = "Settings", Size = 55 },
            Record = new CanopyRecordPanel {
                HeaderStatus = "health",
                HeaderFacts = { "version", "owner" },
                Fields = { new CanopyColumn("owner", "Contact"), new CanopyColumn("settings", "Settings in use") },
                Sections = { new CanopyRecordSection("settings", "Settings in use") { Fields = { "settings" } } }
            }
        };
        view.Columns.Add(new CanopyColumn("name", "Name") { Sizing = CanopyColumnSizing.Fixed(260) });
        view.Columns.Add(new CanopyColumn("health", "Health") { Sizing = CanopyColumnSizing.Fixed(110) });
        view.Columns.Add(new CanopyColumn("version", "Version") { Sizing = CanopyColumnSizing.Fixed(90) });

        var warsaw = Node("warsaw", "Warsaw", "Healthy", Tone.Success, "", "Infrastructure team", SiteSettings("Warsaw", 90));
        warsaw.Expanded = true;
        var relay = Node("waw-relay-01", "WAW-RELAY-01", "Warning", Tone.Warning, "4.2.1", "Marta Nowak", RelaySettings("WAW-RELAY-01", "Warsaw", 90, 25));
        relay.Expanded = true;
        relay.Children.Add(Node("waw-relay-01-smtp", "SMTP listener", "Healthy", Tone.Success, "4.2.1", "Marta Nowak", ListenerSettings(25, 200)));
        relay.Children.Add(Node("waw-relay-01-queue", "Delivery queue", "Warning", Tone.Warning, "4.2.1", "Marta Nowak", QueueSettings()));
        warsaw.Children.Add(relay);
        warsaw.Children.Add(Node("waw-relay-02", "WAW-RELAY-02", "Healthy", Tone.Success, "4.2.1", "Marta Nowak", RelaySettings("WAW-RELAY-02", "Warsaw", 90, 587)));
        view.Roots.Add(warsaw);

        var oslo = Node("oslo", "Oslo", "Healthy", Tone.Success, "", "Nordic operations", SiteSettings("Oslo", 30));
        oslo.Expanded = true;
        oslo.Children.Add(Node("osl-relay-01", "OSL-RELAY-01", "Healthy", Tone.Success, "4.1.8", "Ingrid Berg", RelaySettings("OSL-RELAY-01", "Oslo", 30, 25)));
        // A node that carries nothing but its name shows that there is nothing to read.
        oslo.Children.Add(new CanopyNode("osl-spare", "OSL-SPARE (not installed)"));
        view.Roots.Add(oslo);
        return view;
    }

    private static CanopyNode Node(string id, string label, string health, Tone tone, string version, string owner, CanopyPropertySheet settings) {
        var node = new CanopyNode(id, label);
        node.Cells["health"] = new CanopyCell(health) { Tone = tone };
        node.Cells["version"] = version;
        node.Fields["owner"] = owner;
        node.Fields["settings"] = CanopyCell.Sheet(settings);
        return node;
    }

    private static CanopyPropertySheet SiteSettings(string site, int days) => new CanopyPropertySheet("site", site) {
        Sections = {
            new CanopySheetSection("defaults", "Defaults for servers in this site") {
                Properties = {
                    new CanopySheetProperty("History.Days", "Keep history", Days(days)) {
                        State = days == 30 ? CanopySheetState.Default : CanopySheetState.Set, Default = Days(30), Description = "How long delivered messages stay searchable."
                    },
                    new CanopySheetProperty("Domains", "Accepted domains", CanopyCell.List("contoso.com", "fabrikam.com")) { State = CanopySheetState.Set }
                }
            }
        }
    };

    private static CanopyPropertySheet RelaySettings(string name, string site, int days, int port) {
        var file = new CanopyCell("Configuration file") { Href = "https://example.com/relay/configuration" };
        var password = CanopySheetProperty.Secret("Mail.Password", "Relay password", true);
        password.Source = file;
        password.State = CanopySheetState.Set;
        return new CanopyPropertySheet("relay", name) {
            Sections = {
                new CanopySheetSection("service", "Service") {
                    Properties = {
                        new CanopySheetProperty("Service.Name", "Service name", name) { State = CanopySheetState.Set, Source = file, Default = "Relay", Description = "The name shown in logs and notifications." },
                        new CanopySheetProperty("Service.Endpoint", "Management address", "https://" + name.ToLowerInvariant() + ".contoso.com:8443/management") {
                            State = CanopySheetState.Set, Source = file, Default = "https://localhost:8443/", Fields = { new CanopyCellField("Takes effect", "After a restart") }
                        }
                    }
                },
                new CanopySheetSection("mail", "Mail delivery") {
                    Properties = {
                        new CanopySheetProperty("Mail.Port", "Port", port) { State = port == 25 ? CanopySheetState.Default : CanopySheetState.Set, Default = 25 },
                        new CanopySheetProperty("Mail.Tls", "Require TLS", true) { State = CanopySheetState.Set, Source = "Environment variable", Default = false },
                        password
                    }
                },
                new CanopySheetSection("history", "History") {
                    Properties = {
                        new CanopySheetProperty("History.Days", "Keep history", Days(days)) { State = CanopySheetState.Inherited, Source = "Site: " + site, Default = Days(30) },
                        new CanopySheetProperty("History.Compress", "Compress archives", false) { State = CanopySheetState.Default, Default = false }
                    }
                }
            }
        };
    }

    private static CanopyPropertySheet ListenerSettings(int port, int connections) => new CanopyPropertySheet("listener", "SMTP listener") {
        Sections = {
            new CanopySheetSection("network", "Network") {
                Properties = {
                    new CanopySheetProperty("Port", "Port", port) { State = CanopySheetState.Default, Default = 25 },
                    new CanopySheetProperty("Connections", "Connections at the same time", connections) { State = CanopySheetState.Set, Default = 100 }
                }
            }
        }
    };

    private static CanopyPropertySheet QueueSettings() => new CanopyPropertySheet("queue", "Delivery queue") {
        Sections = {
            new CanopySheetSection("retry", "Retries") {
                Properties = {
                    new CanopySheetProperty("Retry.Every", "Try again after", new CanopyCell(15) { Text = "15 minutes" }) { State = CanopySheetState.Default, Default = new CanopyCell(15) { Text = "15 minutes" } },
                    new CanopySheetProperty("Retry.Limit", "Give up after", new CanopyCell(4) { Text = "4 hours", Tone = Tone.Warning }) {
                        State = CanopySheetState.Set, Default = new CanopyCell(48) { Text = "48 hours" }, Description = "Messages older than this are returned to the sender."
                    }
                }
            }
        }
    };

    private static CanopyCell Days(int days) => new CanopyCell(days) { Text = days + " days" };
}
