using CanopyX.Html;

namespace CanopyX.Examples;

/// <summary>
/// A grid authored from a typed record (docs/typed-grids.md): columns come from member expressions, so renaming a member
/// changes the grid with it or fails the build, and the rows come straight from the records. typed-grid.html.
/// </summary>
internal static class TypedGridExample {
    internal enum Health { Healthy, Degraded, Down }

    internal sealed class Owner {
        public string Team { get; set; } = string.Empty;
        public string Contact { get; set; } = string.Empty;
    }

    internal sealed class Server {
        public string HostName { get; set; } = string.Empty;
        public string Site { get; set; } = string.Empty;
        public Owner Owner { get; set; } = new Owner();
        public Health Health { get; set; }
        public int Cores { get; set; }
        public double LoadAverage { get; set; }
        public long DiskBytes { get; set; }
        public DateTime LastSeenUtc { get; set; }
        public string? Notes { get; set; }
        public List<CanopyCellPeriod> Uptime { get; set; } = new List<CanopyCellPeriod>();
    }

    private static readonly string[] Sites = { "Oslo", "Lyon", "Rome", "Porto", "Gdansk" };
    private static readonly string[] Teams = { "Platform", "Data", "Identity", "Network" };
    private static readonly string[] Contacts = { "Ada", "Brook", "Casey", "Dana", "Eli" };

    internal static void Write(string output) {
        foreach (var theme in new[] { ThemeMode.Light, ThemeMode.Dark }) {
            Create().View.Save(Path.Combine(output, "typed-grid" + (theme == ThemeMode.Dark ? "-dark" : string.Empty) + ".html"),
                new CanopyHtmlOptions { Title = "Servers from typed records", Theme = theme, Height = "600px" });
        }
    }

    internal static CanopyDataGridView<Server> Create() {
        // Settings name columns through the same members (a column's id is its member path), and the whole grid is one chain.
        return Canopy.DataGrid<Server>("typed-servers", "Servers", server => server.HostName)
            .Column(x => x.HostName, "Server", column => { column.Sortable = true; column.RowHeader = true; })
            .Column(x => x.Site, configure: column => column.Sortable = true)
            .Column(x => x.Owner.Team, "Team", column => column.Sortable = true)
            .Column(x => x.Health, configure: column => {
                column.Sortable = true;
                column.Presenter = CanopyGridPresenter.State(new Dictionary<string, Tone> { ["Down"] = Tone.Danger, ["Degraded"] = Tone.Warning, ["Healthy"] = Tone.Success });
            })
            .Column(x => x.Cores, configure: column => column.Sortable = true)
            .Column(x => x.LoadAverage, "Load", column => column.Sortable = true, load => new CanopyCell(load) { Text = load.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture) })
            .Column(x => x.DiskBytes, "Disk", column => column.Sortable = true, bytes => new CanopyCell(bytes) { Text = (bytes / 1_000_000_000L).ToString("N0", System.Globalization.CultureInfo.InvariantCulture) + " GB" })
            .Column(x => x.LastSeenUtc, "Last seen", column => column.Sortable = true)
            // A history member becomes a status strip whose raw value is a summary, so it sorts and filters by it.
            .StatusStrip(x => x.Uptime, "Last 12 hours", column => column.Sortable = true,
                periods => periods.Count(period => period.State != "Up") + " of " + periods.Count + " not up")
            // Drawer-only values.
            .Field(x => x.Owner.Contact, "Contact")
            .Field(x => x.Notes)
            .View(view => {
                view.Selection = CanopySelectionMode.Multiple;
                view.PageSize = 200;
                view.Noun = "servers";
                view.RowAction = CanopyGridRowAction.Details;
                view.FacetPanel = new CanopyFacetPanel().Facet("site").Facet("health").Facet("loadAverage");
            })
            .Rows(Servers());
    }

    private static IEnumerable<Server> Servers() {
        var random = new Random(41);
        var history = new Random(97);
        var start = new DateTime(2026, 9, 1, 0, 0, 0, DateTimeKind.Utc);
        for (var i = 1; i <= 120; i++) {
            var roll = random.Next(20);
            yield return new Server {
                HostName = "srv-" + i.ToString("000", System.Globalization.CultureInfo.InvariantCulture),
                Site = Sites[i % Sites.Length],
                Owner = new Owner { Team = Teams[random.Next(Teams.Length)], Contact = Contacts[random.Next(Contacts.Length)] },
                Health = roll == 0 ? Health.Down : roll < 4 ? Health.Degraded : Health.Healthy,
                Cores = 4 << random.Next(4),
                LoadAverage = Math.Round(random.NextDouble() * 6, 2),
                DiskBytes = (long)(random.Next(200, 8000)) * 1_000_000_000L,
                LastSeenUtc = start.AddMinutes(random.Next(60 * 24 * 30)),
                Notes = roll < 4 ? "Watch the fan speed after the last firmware update." : null,
                Uptime = Enumerable.Range(0, 12).Select(hour => {
                    var state = history.Next(30) == 0 ? "Down" : history.Next(12) == 0 ? "Degraded" : "Up";
                    return new CanopyCellPeriod(start.AddHours(hour).ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture), state: state,
                        tone: state == "Down" ? Tone.Danger : state == "Degraded" ? Tone.Warning : Tone.Success);
                }).ToList()
            };
        }
    }
}
