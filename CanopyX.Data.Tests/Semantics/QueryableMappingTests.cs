using Xunit;

namespace CanopyX.Data.Tests;

/// <summary>Mapped expressions over records in memory: a missing reference on the way to a member is a missing value, and
/// everything else in the expression keeps its C# meaning.</summary>
public sealed class QueryableMappingTests {
    private static readonly DateTime Epoch = new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc);
    private static readonly Item[] Items = {
        new Item { Id = 1, Value = 7, Part = new Part { Size = 3, Made = Epoch, Name = "bolt", Code = "12", Codes = new[] { 40, 41 }, Link = "https://example.org/" } },
        new Item { Id = 2 }
    };

    [Fact]
    public async Task NullableMembers_AndCapturedValues_KeepTheirMeaning() {
        var date = Epoch;
        Assert.Equal(new object?[] { 7L, 0L }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Value.HasValue ? x.Value.Value : 0)));
        Assert.Equal(new object?[] { true, false }, await Values(CanopyColumnKind.Text, map => map.Column("v", x => x.Value.HasValue)));
        Assert.Equal(new object?[] { 7L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Value!.Value)));
        Assert.Equal(new object?[] { Epoch.AddDays(1), Epoch.AddDays(2) }, await Values(CanopyColumnKind.DateTime, map => map.Column("v", x => date.AddDays(x.Id))));
        Assert.Equal(new object?[] { (long)Epoch.Year, (long)Epoch.Year }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => date.Year)));
    }

    [Fact]
    public async Task MissingReferences_AreMissingValuesThroughTheWholeExpression() {
        Assert.Equal(new object?[] { 3L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Part!.Size)));
        Assert.Equal(new object?[] { 4L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Part!.Size + 1)));
        Assert.Equal(new object?[] { 2026L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Part!.Made!.Value.Year)));
        Assert.Equal(new object?[] { Epoch.AddDays(3), null }, await Values(CanopyColumnKind.DateTime, map => map.Column("v", x => x.Part!.Made!.Value.AddDays(x.Part.Size))));
        Assert.Equal(new object?[] { 3L, null }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => x.Id > 0 ? x.Part!.Size : 0)));
        Assert.Equal(new object?[] { true, false }, await Values(CanopyColumnKind.Text, map => map.Column("v", x => x.Part!.Size > 2 && x.Id > 0)));
        Assert.Equal(new object?[] { "bolt", "none" }, await Values(CanopyColumnKind.Text, map => map.Column("v", x => x.Part!.Name ?? "none")));
    }

    [Fact]
    public async Task CallsOnAMissingReference_AreMissingValuesUnlessTheMethodAcceptsNull() {
        async Task Text(object?[] expected, System.Linq.Expressions.Expression<Func<Item, string?>> value) =>
            Assert.Equal(expected, await Values(CanopyColumnKind.Text, map => map.Column("v", value)));
        async Task Number(object?[] expected, System.Linq.Expressions.Expression<Func<Item, int>> value) =>
            Assert.Equal(expected, await Values(CanopyColumnKind.Number, map => map.Column("v", value)));
        async Task Flag(object?[] expected, System.Linq.Expressions.Expression<Func<Item, bool>> value) =>
            Assert.Equal(expected, await Values(CanopyColumnKind.Text, map => map.Column("v", value)));
        var names = new Dictionary<string, int> { ["bolt"] = 7 };
        string? none = null;

        await Text(new object?[] { "bolt", null }, x => x.Part!.Name!.Trim());
        await Text(new object?[] { "BOLT", null }, x => x.Part!.Name!.Trim().ToUpperInvariant());
        await Text(new object?[] { "b", null }, x => x.Part!.Name![0].ToString());
        await Text(new object?[] { "bolt", "-" }, x => x.Part!.Name!.Trim() ?? "-");
        await Text(new object?[] { "bolt!", "none" }, x => x.Id > 1 ? "none" : x.Part!.Name!.Trim() + "!");
        await Number(new object?[] { 5L, null }, x => x.Part!.Name!.Trim().Length + 1);
        await Number(new object?[] { 3L, null }, x => x.Part!.Name!.Count(letter => letter > 'k'));
        await Number(new object?[] { 2L, null }, x => x.Part!.Codes!.Length);
        await Number(new object?[] { 40L, null }, x => x.Part!.Codes![0]);
        await Number(new object?[] { 7L, null }, x => names[x.Part!.Name!]);
        await Number(new object?[] { 12L, null }, x => int.Parse(x.Part!.Code!));
        await Flag(new object?[] { true, null }, x => "a bolt".Contains(x.Part!.Name!));

        // A method that accepts null answers for itself, and a captured null still fails as C# does.
        await Flag(new object?[] { false, true }, x => string.IsNullOrEmpty(x.Part!.Name));
        await Flag(new object?[] { true, false }, x => string.Equals(x.Part!.Name, "bolt"));
        await Text(new object?[] { "<bolt>", "<>" }, x => string.Concat("<", x.Part!.Name, ">"));
        await Text(new object?[] { "bolt", "?" }, x => OrMark(x.Part!.Name));
        await Assert.ThrowsAsync<NullReferenceException>(() => Values(CanopyColumnKind.Text, map => map.Column("v", x => none!.Trim() + x.Id)));
    }

    /// <summary>What each kind of operation gives for a loaded reference and for a missing one.</summary>
    public static TheoryData<string, System.Linq.Expressions.LambdaExpression, object?, object?> Operations() {
        var data = new TheoryData<string, System.Linq.Expressions.LambdaExpression, object?, object?>();
        void Add<TValue>(string name, System.Linq.Expressions.Expression<Func<Item, TValue>> value, object? loaded, object? missing) => data.Add(name, value, loaded, missing);
        var table = new[] { 10, 20, 30, 40, 50 };
        var grid = new[,] { { 1, 2, 3, 4 } };
        var list = new List<int>(table);
        // Operators.
        Add("shift", x => x.Part!.Size << 1, 6L, null);
        Add("shift by", x => 1 >> x.Part!.Size, 0L, null);
        Add("mask", x => x.Part!.Size & 1, 1L, null);
        Add("complement", x => ~x.Part!.Size, -4L, null);
        Add("negation", x => -x.Part!.Size, -3L, null);
        Add("conversion", x => (double)x.Part!.Size / 2, 1.5, null);
        Add("comparison", x => x.Part!.Size < 5, true, false);
        Add("date difference", x => (x.Part!.Made!.Value - Epoch).Days, 0L, null);
        // Indexes, whether the array or the index is missing.
        Add("array index", x => table[x.Part!.Size], 40L, null);
        Add("array by array", x => table[x.Part!.Codes![0] - 39], 20L, null);
        Add("two-dimensional index", x => grid[0, x.Part!.Size], 4L, null);
        Add("list index", x => list[x.Part!.Size], 40L, null);
        Add("text index", x => "abcdef"[x.Part!.Size].ToString(), "d", null);
        // Calls the framework refuses null for, as the instance's argument or a static one's.
        Add("join", x => string.Join(",", x.Part!.Codes!), "40,41", null);
        Add("replace", x => "a bolt".Replace(x.Part!.Name!, "X"), "a X", null);
        Add("substring", x => "abcdef".Substring(x.Part!.Size), "def", null);
        Add("math", x => Math.Max(x.Part!.Size, 1), 3L, null);
        Add("sequence", x => x.Part!.Codes!.Sum(), 81L, null);
        Add("contains", x => x.Part!.Codes!.Contains(40), true, null);
        Add("constructor", x => new Uri(x.Part!.Link!).Host, "example.org", null);
        Add("constructed date", x => new DateTime(2026, x.Part!.Size, 1).Month, 3L, null);
        Add("array of values", x => new[] { x.Part!.Size, 4 }.Max(), 4L, null);
        // Inside the lambda of a collection's method, a nullable result leaves the missing value to the mapping.
        Add("nested lambda", x => new[] { 1 }.Select(item => (int?)(item + x.Part!.Size)).First() ?? -1, 4L, -1L);
        // Lists and objects made with arguments, elements and members, each of which can be the missing one.
        Add("list copied and filled", x => new List<int>(x.Part!.Codes!) { x.Id }.Count, 3L, null);
        Add("list of values", x => new List<int> { x.Id, x.Part!.Size }.Count, 2L, null);
        Add("list of texts", x => new List<string?> { x.Part!.Name, "a" }.Count, 2L, 2L);
        Add("dictionary key", x => new Dictionary<string, int> { { x.Part!.Name!, 1 } }.Count, 1L, null);
        Add("object made and assigned", x => new Made(x.Part!.Size) { Extra = x.Id }.Total, 4L, null);
        Add("object assigned", x => new Made(1) { Extra = x.Part!.Size }.Total, 4L, null);
        Add("object with a filled member", x => new Made(x.Part!.Size) { Inner = { Size = x.Part.Size }, Codes = { x.Id, x.Part.Size } }.Total, 8L, null);
        Add("object with a loaded member", x => new Made(1) { Inner = { Size = x.Id }, Codes = { x.Id } }.Total, 3L, 4L);
        // Calls that take null as a value.
        Add("replace with nothing", x => "a bolt".Replace("bolt", x.Part!.Name), "a bolt", "a ");
        Add("white space", x => string.IsNullOrWhiteSpace(x.Part!.Name), false, true);
        Add("compare", x => string.Compare(x.Part!.Name, "bolt") == 0, true, false);
        Add("format", x => string.Format("<{0}>", x.Part!.Name), "<bolt>", "<>");
        Add("joined texts", x => string.Join("-", new[] { "a", x.Part!.Name }), "a-bolt", "a-");
        Add("operator", x => x.Part!.Name + "!", "bolt!", "!");
        Add("equality", x => x.Part!.Name == null, false, true);
        return data;
    }

    [Theory, MemberData(nameof(Operations))]
    public async Task AnOperationOnAMissingValue_IsMissingUnlessItAcceptsNull(string name, System.Linq.Expressions.LambdaExpression value, object? loaded, object? missing) {
        Assert.NotEmpty(name);
        var method = typeof(QueryableMappingTests).GetMethod(nameof(Operation), System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static)!.MakeGenericMethod(value.ReturnType);
        Assert.Equal(new[] { loaded, missing }, await (Task<object?[]>)method.Invoke(null, new object[] { value })!);
    }

    private static Task<object?[]> Operation<TValue>(System.Linq.Expressions.Expression<Func<Item, TValue>> value) =>
        Values(Type.GetTypeCode(typeof(TValue)) is TypeCode.Int32 or TypeCode.Double ? CanopyColumnKind.Number : CanopyColumnKind.Text, map => map.Column("v", value));

    [Fact]
    public async Task ARefusedNull_LeavesTheNullsTheSameCallAccepts() {
        var rows = new[] { new Item { Id = 1, Part = new Part { Name = null, Code = "x" } }, new Item { Id = 2, Part = new Part { Name = "bolt", Code = null } } };
        Assert.Equal(new object?[] { null, "a " }, await Values(CanopyColumnKind.Text, map => map.Column("v", x => "a bolt".Replace(x.Part!.Name!, x.Part.Code)), rows));
    }

    /// <summary>A refusal belongs to the operands that were null, however many a call has.</summary>
    [Fact]
    public async Task ManyOperands_KeepTheirRefusalsApart() {
        var rows = new[] { 1, 2, 3 }.Select(id => new Item { Id = id, Part = id == 2 ? null : new Part { Name = "bolt" } }).ToArray();
        Assert.Equal(new object?[] { 17L, null, 17L }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => new Dictionary<string, string?> {
            { x.Key(1), x.Nothing }, { x.Key(2), x.Nothing }, { x.Key(3), x.Nothing }, { x.Key(4), x.Nothing }, { x.Key(5), x.Nothing }, { x.Key(6), x.Nothing }, { x.Key(7), x.Nothing }, { x.Key(8), x.Nothing },
            { x.Key(9), x.Nothing }, { x.Key(10), x.Nothing }, { x.Key(11), x.Nothing }, { x.Key(12), x.Nothing }, { x.Key(13), x.Nothing }, { x.Key(14), x.Nothing }, { x.Key(15), x.Nothing }, { x.Key(16), x.Nothing },
            { x.Part!.Name!, x.Nothing } }.Count), rows));
        Assert.Equal(new object?[] { 17L, null, 17L }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => new Dictionary<string, string?> {
            { x.Key(1), x.Key(0) }, { x.Key(2), x.Key(0) }, { x.Key(3), x.Key(0) }, { x.Key(4), x.Key(0) }, { x.Key(5), x.Key(0) }, { x.Key(6), x.Key(0) }, { x.Key(7), x.Key(0) }, { x.Key(8), x.Key(0) },
            { x.Key(9), x.Key(0) }, { x.Key(10), x.Key(0) }, { x.Key(11), x.Key(0) }, { x.Key(12), x.Key(0) }, { x.Key(13), x.Key(0) }, { x.Key(14), x.Key(0) }, { x.Key(15), x.Key(0) }, { x.Key(16), x.Key(0) },
            { x.Part!.Name!, x.Nothing } }.Count), rows));
        // The texts of an array are values of the array, not operands of the call.
        Assert.Equal(new object?[] { 38L, 34L, 38L }, await Values(CanopyColumnKind.Number, map => map.Column("v", x => string.Concat(new[] { x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0),
            x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Key(0), x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing,
            x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Nothing, x.Part!.Name }).Length), rows));
    }

    private static string OrMark(string? value) => value ?? "?";

    private static async Task<object?[]> Values(CanopyColumnKind kind, Func<CanopyColumnMap<Item>, CanopyColumnMap<Item>> column, Item[]? rows = null) {
        var view = new CanopyDataGridView("items", "Items") { Source = CanopyGridSource.HostedOffset() };
        view.Columns.Add(new CanopyColumn("v", "Value") { Kind = kind, Sortable = true });
        var map = column(new CanopyColumnMap<Item>(view).Key(x => x.Id));
        var provider = new CanopyQueryableProvider<Item>((rows ?? Items).AsQueryable(), map);
        var page = await provider.QueryAsync(CanopyRequestParser.ParseQuery("{\"offset\":0,\"limit\":10}", map.Schema), default);
        return page.Rows.OrderBy(row => row.Id, StringComparer.Ordinal).Select(row => CanopyDataValues.Normalize(row.Cells["v"]?.Value)).ToArray();
    }

    private sealed class Made {
        private readonly int _start;
        public Made(int start) { _start = start; }
        public int Extra { get; set; }
        public Part Inner { get; } = new Part();
        public List<int> Codes { get; } = new List<int>();
        public int Total => _start + Extra + Inner.Size + Codes.Count;
    }

    private sealed class Item {
        public int Id { get; set; }
        public int? Value { get; set; }
        public Part? Part { get; set; }
        public string? Nothing => null;
        public string Key(int index) => "k" + index;
    }

    private sealed class Part {
        public int Size { get; set; }
        public DateTime? Made { get; set; }
        public string? Name { get; set; }
        public string? Code { get; set; }
        public int[]? Codes { get; set; }
        public string? Link { get; set; }
    }
}
