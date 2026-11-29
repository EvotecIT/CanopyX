using System.Globalization;

namespace CanopyX.Tests.Changes;

internal static class ChangeReportFixture {
    internal static CanopyChangeList Create() {
        var list = new CanopyChangeList("policy-files", "Policy files");
        for (var file = 0; file < 300; file++) {
            var number = file.ToString("D3", CultureInfo.InvariantCulture);
            var name = "policy-" + number + ".ini";
            var path = "Policies/Machine/" + name;
            var diff = new CanopyTextDiff("diff-" + number, name) { Path = path };
            var hunk = new CanopyDiffHunk(1, 1);
            for (var line = 0; line < 60; line++) {
                var prefix = "AdministrativeTemplate/Computer/Policies/Setting" + line.ToString("D2", CultureInfo.InvariantCulture);
                hunk.Line(CanopyDiffLineKind.Removed, prefix + "=audit; reporting level: warning");
                hunk.Line(CanopyDiffLineKind.Added, prefix + "=enforce; reporting level: warning");
            }

            diff.Hunks.Add(hunk);
            list.Items.Add(new CanopyChangeItem("file-" + number, CanopyChangeKind.Modified, path) { Diff = diff }
                .Fact("Owner", "Operations", "Policy administrators")
                .Fact("Signer", null, "Contoso")
                .Fact("Version", "17", "18"));
        }

        return list;
    }
}
