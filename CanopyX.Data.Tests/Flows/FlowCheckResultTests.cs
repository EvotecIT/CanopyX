using System;
using System.Text.Json;
using Xunit;

namespace CanopyX.Data.Tests.Flows;

public sealed class FlowCheckResultTests {
    [Fact]
    public void CheckResultWritesAll200RowsAndRejectsOverflow() {
        var result = CanopyFlowCheckResult.Pass();
        for (var count = 0; count < 200; count++) result.Detail("Row", count.ToString());
        using var json = JsonDocument.Parse(result.ToJson());
        var details = json.RootElement.GetProperty("details");
        Assert.Equal(200, details.GetArrayLength());
        Assert.Equal("199", details[199].GetProperty("value").GetString());

        Assert.Throws<InvalidOperationException>(() => result.Detail("Overflow", "201"));
        result.Details.Add(new CanopyFlowDetail("Overflow", "201"));
        Assert.Throws<InvalidOperationException>(() => result.ToJson());
    }
}
