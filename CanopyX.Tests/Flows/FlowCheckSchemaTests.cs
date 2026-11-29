using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Flows;

public sealed class FlowCheckSchemaTests {
    [Theory]
    [InlineData("""
        {"label":"Port","value":587,"was":25,"tone":"warning"}
        """, true)]
    [InlineData("""
        {"label":"TLS","value":true,"was":false}
        """, true)]
    [InlineData("""
        {"label":"Server","value":"Ready"}
        """, true)]
    [InlineData("""
        {"label":"Server","value":"Ready","tone":"custom"}
        """, false)]
    [InlineData("""
        {"label":"Server","value":"Ready","was":{}}
        """, false)]
    [InlineData("""
        {"label":"Server","value":"Ready","was":null}
        """, false)]
    public void Schema_RecognizesFlowCheckDetailRows(string row, bool valid) {
        var result = "{\"status\":\"pass\",\"details\":[" + row + "]}";
        Assert.Equal(valid, ProtocolSchema.Evaluate(result).IsValid);
    }
}
