using CanopyX.Tests.Protocol;
using System.Text.Json.Nodes;

namespace CanopyX.Tests.Grids;

public sealed class GridPhoneCardTests {
    private static CanopyDataGridView View() {
        var view = new CanopyDataGridView("hosts", "Hosts");
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("status", "Status") { PhoneCard = CanopyPhoneCardPlace.Lead });
        view.Columns.Add(new CanopyColumn("days", "Days") { Kind = CanopyColumnKind.Number, PhoneCard = CanopyPhoneCardPlace.Shown });
        view.Columns.Add(new CanopyColumn("domain", "Domain"));
        return view;
    }

    [Fact]
    public void PhoneCard_LeadAndShown_AreWrittenValidAndCopiedWithTheColumn() {
        var view = View();
        string json = view.ToJson();

        ProtocolSchema.AssertValid(json, "phone card places");
        Assert.Contains("\"id\":\"status\"", json);
        Assert.Contains("\"phoneCard\":\"lead\"", json);
        Assert.Contains("\"phoneCard\":\"shown\"", json);
        Assert.Equal(2, json.Split("\"phoneCard\"").Length - 1);
        var compared = CanopyDatasetComparer.Compare(view.Rows, view.Rows).ToView("compared", "Compared", view.Columns);
        Assert.Equal(CanopyPhoneCardPlace.Lead, compared.Columns.Single(column => column.Id == "status").PhoneCard);
    }

    [Fact]
    public void PhoneCard_TwoLeadsOrAnUnknownPlace_AreRefused() {
        var view = View();
        view.Columns[3].PhoneCard = CanopyPhoneCardPlace.Lead;
        Assert.Contains("one column at most leads", Assert.Throws<InvalidOperationException>(() => view.ToJson()).Message);
        view.Columns[3].PhoneCard = (CanopyPhoneCardPlace)7;
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
    }

    [Fact]
    public void Schema_RefusesAnUnknownPhoneCardPlace() {
        string json = View().ToJson();
        string bad = ProtocolSchema.Mutate(json, root => root["columns"]![1]!.AsObject()["phoneCard"] = "first");
        Assert.False(ProtocolSchema.Evaluate(bad).IsValid);
    }
}
