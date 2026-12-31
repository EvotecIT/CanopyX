using CanopyX.Html;

namespace CanopyX.Examples;

/// <summary>One grid in four structures over the same colours (docs/appearance.md): appearance-ledger, -cards, -sheet and -stripes.html.</summary>
internal static class AppearanceExample {
    internal static void Write(string output) {
        var styles = new Dictionary<string, Action<CanopyAppearance>> {
            ["ledger"] = look => {
                look.Toolbar = CanopyToolbarStyle.Plain;
                look.Header = CanopyHeaderStyle.Rule;
                look.Rows = CanopyRowStyle.Open;
                look.Selection = CanopySelectionStyle.Tint;
                look.Corners = CanopyCornerStyle.Square;
            },
            ["cards"] = look => {
                look.Toolbar = CanopyToolbarStyle.Stacked;
                look.Header = CanopyHeaderStyle.Quiet;
                look.Rows = CanopyRowStyle.Cards;
                look.Selection = CanopySelectionStyle.Outline;
                look.CurrentRow = CanopyCurrentRowStyle.Highlight;
                look.Corners = CanopyCornerStyle.Round;
            },
            ["sheet"] = look => {
                look.Toolbar = CanopyToolbarStyle.Band;
                look.Header = CanopyHeaderStyle.Solid;
                look.Rows = CanopyRowStyle.Grid;
                look.Corners = CanopyCornerStyle.Square;
            },
            ["stripes"] = look => {
                look.Header = CanopyHeaderStyle.Quiet;
                look.Rows = CanopyRowStyle.Striped;
                look.CurrentRow = CanopyCurrentRowStyle.Highlight;
            }
        };
        foreach (var style in styles) {
            foreach (var theme in new[] { ThemeMode.Light, ThemeMode.Dark }) {
                TypedGridExample.Create().Save(
                    Path.Combine(output, "appearance-" + style.Key + (theme == ThemeMode.Dark ? "-dark" : string.Empty) + ".html"),
                    new CanopyHtmlOptions { Title = "Servers: " + style.Key, Theme = theme }.Appearance(style.Value));
            }
        }
    }
}
