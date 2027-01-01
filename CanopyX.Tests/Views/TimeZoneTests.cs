using System;
using Xunit;

namespace CanopyX.Tests;

/// <summary>One time-zone value covers every view: grids and calendars write the zone they were given, the others refuse a named one.</summary>
public sealed class TimeZoneTests {
    [Theory]
    [InlineData("utc", "utc", false)]
    [InlineData("UTC", "utc", false)]
    [InlineData("Local", "local", false)]
    [InlineData("Europe/Warsaw", "Europe/Warsaw", true)]
    [InlineData("America/Argentina/Buenos_Aires", "America/Argentina/Buenos_Aires", true)]
    [InlineData("Etc/GMT+5", "Etc/GMT+5", true)]
    public void Parse_ReadsTheNamesTheDocumentsUse(string text, string name, bool named) {
        var zone = CanopyTimeZone.Parse(text);
        Assert.Equal(name, zone.Name);
        Assert.Equal(named, zone.IsNamed);
        Assert.Equal(zone, CanopyTimeZone.Parse(zone.ToString()));
    }

    [Theory]
    [InlineData("")]
    [InlineData("+0100")]
    [InlineData("Europe//Warsaw")]
    [InlineData("/Europe")]
    [InlineData("Europe/")]
    [InlineData("Europe/Warsaw Time")]
    [InlineData("\u0141/x")]
    public void Parse_RefusesOtherText(string text) => Assert.Throws<ArgumentException>(() => CanopyTimeZone.Parse(text));

    [Fact]
    public void Named_SaysWhichValueItRefuses() {
        Assert.Contains("'Europe/Warsav' is unknown", Assert.Throws<ArgumentException>(() => CanopyTimeZone.Named("Europe/Warsav")).Message);
        Assert.Contains("'Warsaw time' is not a time zone name", Assert.Throws<ArgumentException>(() => CanopyTimeZone.Named("Warsaw time")).Message);
    }

    [Fact]
    public void Grid_WritesANamedZoneInItsOwnField() {
        var view = new CanopyDataGridView("hosts", "Hosts") { Columns = { new CanopyColumn("seen", "Seen") } };
        Assert.DoesNotContain("timeZone", view.ToJson());
        view.TimeZone = CanopyTimeZone.Local;
        Assert.Contains("\"timeZone\":\"local\"", view.ToJson());
        view.TimeZone = CanopyTimeZone.Named("Europe/Warsaw");
        Assert.Contains("\"timeZoneName\":\"Europe/Warsaw\"", view.ToJson());
        Assert.DoesNotContain("\"timeZone\":", view.ToJson());
    }

    [Fact]
    public void ViewsWithoutNamedZones_RefuseThemWhenSet() {
        var zone = CanopyTimeZone.Named("Europe/Warsaw");
        Assert.Throws<ArgumentException>(() => new CanopyFlow("flow", "Flow").TimeZone = zone);
        Assert.Throws<ArgumentException>(() => new CanopyChangeList("changes", "Changes").TimeZone = zone);
        Assert.Throws<ArgumentException>(() => new CanopyPropagation("spread", "Spread").TimeZone = zone);
        Assert.Throws<ArgumentException>(() => CanopyBucket.Calendar(CanopyBucketKind.Day, CanopyTimeZone.Local));
    }
}
