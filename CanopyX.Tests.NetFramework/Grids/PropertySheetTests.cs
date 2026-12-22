using System.Globalization;
using Xunit;

namespace CanopyX.Tests.NetFramework.Grids;

/// <summary>A property sheet turns numbers into text without losing digits on .NET Framework.</summary>
public sealed class PropertySheetTests {
    [Theory]
    [InlineData(1.2345678901234567d)]
    [InlineData(double.Epsilon)]
    [InlineData(-9007199254740.9931d)]
    public void ToView_KeepsEveryDigitOfANumber(double value) {
        var text = Assert.IsType<string>(Cell(value));
        Assert.Equal(value, double.Parse(text, CultureInfo.InvariantCulture));
    }

    [Fact]
    public void ToView_KeepsShortNumbersShort() => Assert.Equal("0.1", Cell(0.1d));

    private static object? Cell(double value) {
        var section = new CanopySheetSection("s", "Section");
        section.Properties.Add(new CanopySheetProperty("p", "Number", value));
        return new CanopyPropertySheet("sheet", "Sheet") { Sections = { section } }.ToView().Rows[0].Cells["value"].Value;
    }
}
