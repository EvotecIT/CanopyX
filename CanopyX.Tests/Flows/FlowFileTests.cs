using System.Text;
using System.Text.Json;
using CanopyX.Data;

namespace CanopyX.Tests.Flows;

/// <summary>File fields: the settings the writer emits and refuses, and the server's checks of submitted files.</summary>
public sealed class FlowFileTests {
    private static CanopyFlow Flow(Action<CanopyFlowField>? configure = null) =>
        new CanopyFlow("upload", "Upload").Step("files", "Files", step => step.File("attachment", "Attachment", configure));

    private static string File(string name, string type, string text) =>
        JsonSerializer.Serialize(new { name, type, size = Encoding.UTF8.GetByteCount(text), data = Convert.ToBase64String(Encoding.UTF8.GetBytes(text)) });

    private static string Proposal(string value) =>
        "{\"kind\":\"flowSubmission\",\"flow\":\"upload\",\"version\":1,\"mode\":\"create\",\"values\":{\"attachment\":" + value + "},\"secrets\":{},\"changes\":[],\"patch\":[]}";

    [Fact]
    public void FileSettings_AreWrittenOnlyWhenSetAndReadBack() {
        var plain = JsonDocument.Parse(Flow().ToContract()).RootElement.GetProperty("steps")[0].GetProperty("fields")[0];
        Assert.Equal(new[] { "id", "type", "label" }, plain.EnumerateObject().Select(property => property.Name));
        Assert.Equal("file", plain.GetProperty("type").GetString());

        var json = Flow(f => f.Accept(new[] { "application/pdf", "image/*", ".pem" }).MaxBytes(1048576).Multiple().Count(1, 5)).ToContract();
        var field = JsonDocument.Parse(json).RootElement.GetProperty("steps")[0].GetProperty("fields")[0];
        Assert.Equal(new[] { "application/pdf", "image/*", ".pem" }, field.GetProperty("accept").EnumerateArray().Select(item => item.GetString()));
        Assert.Equal(1048576, field.GetProperty("maxBytes").GetInt64());
        Assert.True(field.GetProperty("multiple").GetBoolean());
        Assert.Equal(5, field.GetProperty("validation").GetProperty("maxItems").GetInt32());
        var read = CanopyFlow.FromContract(json).Steps[0].Fields[0];
        Assert.Equal((CanopyFlowFieldKind.File, 1048576L, true, 3), (read.Kind, read.MaxBytes!.Value, read.Multiple, read.Accept.Count));
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
        Assert.True(FlowSamples.Evaluate(json).IsValid, "The schema takes a count of files.");
        Assert.False(FlowSamples.Evaluate(json.Replace(",\"multiple\":true", "")).IsValid, "A field taking one file has no count.");
    }

    [Fact]
    public void FileSettings_AreRefusedWhereTheyDoNotFit() {
        static string Problem(Action<CanopyFlowStep> configure, Action<CanopyFlow>? flow = null) => Assert.Throws<InvalidOperationException>(() => {
            var built = new CanopyFlow("f", "F").Step("s", "S", configure);
            flow?.Invoke(built);
            built.ToContract();
        }).Message;
        Assert.Contains("apply to file fields", Problem(step => step.Text("n", "N", f => f.Multiple())));
        Assert.Contains("apply to file fields", Problem(step => step.Text("n", "N", f => f.Accept(new[] { ".pem" }))));
        Assert.Contains("not a MIME type", Problem(step => step.File("n", "N", f => f.Accept(new[] { "pdf" }))));
        Assert.Contains("twice", Problem(step => step.File("n", "N", f => f.Accept(new[] { ".PEM", ".pem" }))));
        Assert.Contains("multiple-file", Problem(step => step.File("n", "N", f => f.Count(1, 2))));
        Assert.Contains("at most 20 files", Problem(step => step.File("n", "N", f => f.Multiple().Count(null, 21))));
        Assert.Contains("no parameter, setting path or default", Problem(step => step.File("n", "N", f => f.Parameter("Path"))));
        Assert.Contains("no parameter, setting path or default", Problem(step => step.File("n", "N", f => f.Path("certificate"))));
        Assert.Contains("no initial value", Problem(step => step.File("n", "N"), flow => flow.Initial["n"] = new object[0]));
        Assert.Contains("a file field", Problem(step => step.File("n", "N"), flow => flow.Presets.Add(new CanopyFlowPreset("p", "P").Value("n", new object[0]))));
        Assert.Throws<ArgumentOutOfRangeException>(() => new CanopyFlowField("n", CanopyFlowFieldKind.File, "N").MaxBytes = 8388609);
        Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract("{\"kind\":\"flow\",\"version\":1,\"id\":\"f\",\"title\":\"F\",\"steps\":[{\"id\":\"s\",\"title\":\"S\",\"fields\":[{\"id\":\"a\",\"type\":\"file\",\"label\":\"A\",\"accept\":[]}]}]}"));
    }

    [Fact]
    public void Submission_ChecksShapeAndRulesAndReadsTheBytes() {
        var flow = Flow(f => f.Required().Multiple().Accept(new[] { ".PEM", "image/*", "application/pdf" }).MaxBytes(16));
        var submission = CanopyFlowSubmission.Parse(flow, Proposal("[" + File("Key.pem", "", "-----BEGIN-----") + "," + File("shot.png", "image/png", "png") + "]"));
        var files = submission.ReadFiles("attachment");
        Assert.Equal(new[] { ("Key.pem", "", "-----BEGIN-----"), ("shot.png", "image/png", "png") }, files.Select(file => (file.Name, file.ContentType, Encoding.UTF8.GetString(file.Bytes))));

        // The shape: base64 of exactly size bytes, a name without a path, the four keys, one file unless the field takes several.
        foreach (var bad in new[] { "[{\"name\":\"a.pdf\",\"type\":\"\",\"size\":4,\"data\":\"YWJj\"}]", "[{\"name\":\"a.pdf\",\"type\":\"\",\"size\":3,\"data\":\"YW Jj\"}]", "[{\"name\":\"a.pdf\",\"type\":\"\",\"size\":3,\"data\":\"YWJ\\n\"}]",
            "[" + File("dir/a.pdf", "application/pdf", "abc") + "]", "[{\"name\":\"a.pdf\",\"type\":\"\",\"size\":3,\"data\":\"YWJj\",\"path\":\"C:\"}]", "\"a.pdf\"" })
            Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal(bad)));
        Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(Flow(), Proposal("[" + File("a.txt", "", "a") + "," + File("b.txt", "", "b") + "]")));

        // The rules: required, the size limit and the accepted types, each message naming the file.
        string Error(string value) => Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal(value))).FieldErrors["attachment"];
        Assert.Equal("Attachment is required.", Error("[]"));
        Assert.Equal("big.pdf is larger than 16 B.", Error("[" + File("big.pdf", "application/pdf", new string('x', 17)) + "]"));
        Assert.Equal("notes.txt is not a type this field accepts.", Error("[" + File("notes.txt", "text/plain", "hi") + "]"));
    }

    [Fact]
    public void EditSubmission_CarriesFilesOnlyInTheValues() {
        var flow = new CanopyFlow("upload", "Upload").Step("files", "Files", step => step
            .Text("host", "Host", f => f.Path("mail.host"))
            .File("attachment", "Attachment"));
        flow.Initial["host"] = "old.example.com";
        var proposal = "{\"kind\":\"flowSubmission\",\"flow\":\"upload\",\"version\":1,\"mode\":\"edit\",\"values\":{\"host\":\"new.example.com\",\"attachment\":[" + File("a.txt", "text/plain", "a") + "]},\"secrets\":{},\"changes\":[],\"patch\":[]}";
        var submission = CanopyFlowSubmission.Parse(flow, proposal);
        Assert.Equal("host", Assert.Single(submission.Changes).FieldId);
        Assert.Equal("/mail/host", Assert.Single(submission.Patch).Path);
        Assert.Single(submission.ReadFiles("attachment"));
    }

    [Fact]
    public void Submission_ReadsAFileAsLargeAsTheFieldAllows() {
        // The largest file a field takes travels as almost 11 MiB of base64, past the 4 MiB other documents are held to.
        var text = new string('x', 8388608);
        var flow = Flow(f => f.MaxBytes(8388608));
        Assert.Equal(8388608, CanopyFlowSubmission.Parse(flow, Proposal("[" + File("big.log", "text/plain", text) + "]")).ReadFiles("attachment")[0].Bytes.Length);
    }

    [Fact]
    public void Drafts_NeverHoldFiles() {
        var draft = "{\"flow\":\"upload\",\"draft\":{\"kind\":\"flowDraft\",\"version\":1,\"flow\":\"upload\",\"step\":\"files\",\"values\":{\"attachment\":[" + File("a.txt", "", "a") + "]}}}";
        Assert.Contains("file field", Assert.Throws<CanopyRequestException>(() => CanopyFlowResponses.Draft(Flow(), draft)).Message);
    }
}
