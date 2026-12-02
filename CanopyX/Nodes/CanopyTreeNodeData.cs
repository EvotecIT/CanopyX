using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using CanopyX.Json;

namespace CanopyX;

/// <summary>
/// The nodes of an inline tree as compact node data: the <c>nodeData</c> of a <c>canopyx/2</c> view document, which takes the
/// place of its <c>roots</c> (see "Node data" in docs/data-protocol.md). Every object becomes an array of its values that names
/// its keys by a shared shape, and every number and every text that repeats is written once in a shared value table, so a large
/// tree costs a fraction of its object form, before and after compression.
/// </summary>
internal sealed class CanopyTreeNodeData {
    private readonly string _json;

    private CanopyTreeNodeData(int count, string json, bool gzip) {
        NodeCount = count;
        _json = json;
        Gzip = gzip;
    }

    /// <summary>The number of nodes the data holds, at every level.</summary>
    internal int NodeCount { get; }

    /// <summary>Whether the block is gzip-compressed base64 text rather than JSON.</summary>
    internal bool Gzip { get; }

    /// <summary>
    /// Takes the nodes of an inline tree when <paramref name="options"/> asks for compact node data or, with
    /// <see cref="CanopyRowFormat.Auto"/>, when the tree has more than <see cref="CanopyRowDataOptions.CompactAboveRows"/> nodes;
    /// otherwise returns null and the view keeps its node objects.
    /// </summary>
    internal static CanopyTreeNodeData? For(CanopyTreeView view, CanopyRowDataOptions? options) {
        if (view.Source.Kind != CanopySourceKind.Inline) return null;
        var format = options?.Format ?? CanopyRowFormat.Auto;
        if (format == CanopyRowFormat.Objects) return null;
        var count = Count(view.Roots);
        // A node listed under itself has no end to count: validation rejects it by its repeated id.
        if (count < 0) {
            view.Validate();
            throw new InvalidOperationException("CanopyX: a tree node is listed under itself.");
        }
        if (format == CanopyRowFormat.Auto && count <= CanopyRowDataOptions.CompactAboveRows) return null;
        view.Validate();
        var writer = new CanopyJsonWriter(count * 64);
        writer.BeginArray();
        foreach (var root in view.Roots) root.WriteJson(writer);
        var json = Encode(writer.EndArray().ToString());
        var gzip = format == CanopyRowFormat.CompactGzip ||
            format == CanopyRowFormat.Auto && Encoding.UTF8.GetByteCount(json) > CanopyRowDataOptions.GzipAboveBytes;
        return new CanopyTreeNodeData(count, json, gzip);
    }

    /// <summary>Counts the nodes at every level, or returns -1 when a node appears twice, which a cycle makes it do.</summary>
    private static int Count(IEnumerable<CanopyNode> roots) {
        var count = 0;
        var seen = new HashSet<CanopyNode>();
        var stack = new Stack<CanopyNode>(roots);
        while (stack.Count > 0) {
            var node = stack.Pop();
            if (!seen.Add(node)) return -1;
            count++;
            if (node.HasInlineChildren) foreach (var child in node.Children) stack.Push(child);
        }

        return count;
    }

    /// <summary>The text of the <c>application/x-canopyx-nodes</c> script: the compact JSON, or the base64 text of it gzip-compressed.</summary>
    internal string GetBlock() {
        if (!Gzip) return _json;
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.Optimal, true)) {
            var bytes = Encoding.UTF8.GetBytes(_json);
            gzip.Write(bytes, 0, bytes.Length);
        }

        return Convert.ToBase64String(output.GetBuffer(), 0, (int)output.Length);
    }

    /// <summary>Writes the <c>nodeData</c> descriptor of the view document.</summary>
    internal void WriteDescriptor(CanopyJsonWriter writer) {
        writer.BeginObject().Property("version", 1).Property("count", NodeCount);
        if (Gzip) writer.Property("encoding", "gzip");
        writer.EndObject();
    }

    /// <summary>
    /// Re-encodes the node array that <see cref="CanopyJsonWriter"/> wrote: <c>{ shapes, values, roots }</c>. An object is an array
    /// of its encoded values followed by the index of its shape (the list of its keys); an array starts with -1; a number is the
    /// index of its value; a text that repeats is the index of its value and any other text stays as it is. Texts are compared
    /// by their escaped JSON, which the writer makes the same for equal texts.
    /// </summary>
    internal static string Encode(string json) {
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        var tokens = new Tokenizer(json);
        while (tokens.Next() is var kind && kind != Token.End) {
            if (kind == Token.Number || kind == Token.String && !tokens.IsKey) {
                var text = tokens.Text;
                counts.TryGetValue(text, out var seen);
                counts[text] = seen + 1;
            }
        }

        // Numbers are always table values, so a bare number in the encoded form is a reference; a text is shared once it
        // repeats and is longer than a reference to it would be.
        var values = counts.Where(entry => entry.Key[0] != '"' || entry.Value > 1 && entry.Key.Length > 3)
            .OrderByDescending(entry => entry.Value).ThenBy(entry => entry.Key, StringComparer.Ordinal).Select(entry => entry.Key).ToList();
        var index = new Dictionary<string, int>(values.Count, StringComparer.Ordinal);
        for (var i = 0; i < values.Count; i++) index[values[i]] = i;
        counts.Clear();

        var shapes = new Dictionary<string, int>(StringComparer.Ordinal);
        var shapeList = new List<string>();
        var roots = new StringBuilder(json.Length / 3);
        var frames = new Stack<Frame>();
        tokens = new Tokenizer(json);
        while (tokens.Next() is var kind && kind != Token.End) {
            var frame = frames.Count > 0 ? frames.Peek() : null;
            if (kind == Token.String && tokens.IsKey) {
                if (frame!.Keys.Length > 0) frame.Keys.Append(',');
                frame.Keys.Append(tokens.Text);
                continue;
            }

            if (kind == Token.EndObject) {
                frames.Pop();
                var keys = frame!.Keys.ToString();
                if (!shapes.TryGetValue(keys, out var shape)) {
                    shape = shapeList.Count;
                    shapes.Add(keys, shape);
                    shapeList.Add(keys);
                }

                if (frame.Values > 0) roots.Append(',');
                roots.Append(shape).Append(']');
                continue;
            }

            if (kind == Token.EndArray) {
                frames.Pop();
                roots.Append(']');
                continue;
            }

            // A value: separated from the one before it in its object or array.
            if (frame != null) {
                if (frame.Array || frame.Values > 0) roots.Append(',');
                frame.Values++;
            }

            switch (kind) {
                case Token.BeginObject:
                    roots.Append('[');
                    frames.Push(new Frame(false));
                    break;
                case Token.BeginArray:
                    roots.Append("[-1");
                    frames.Push(new Frame(true));
                    break;
                case Token.Number:
                    roots.Append(index[tokens.Text]);
                    break;
                case Token.String:
                    if (index.TryGetValue(tokens.Text, out var value)) roots.Append(value);
                    else roots.Append(tokens.Text);
                    break;
                default:
                    roots.Append(tokens.Text);
                    break;
            }
        }

        var output = new StringBuilder(roots.Length + values.Sum(value => value.Length + 1) + shapeList.Sum(shape => shape.Length + 3) + 48);
        output.Append("{\"shapes\":[");
        for (var i = 0; i < shapeList.Count; i++) output.Append(i == 0 ? "[" : ",[").Append(shapeList[i]).Append(']');
        output.Append("],\"values\":[");
        for (var i = 0; i < values.Count; i++) {
            if (i > 0) output.Append(',');
            output.Append(values[i]);
        }

        return output.Append("],\"roots\":").Append(roots).Append('}').ToString();
    }

    private sealed class Frame {
        internal Frame(bool array) => Array = array;
        internal bool Array { get; }
        internal int Values { get; set; }
        internal StringBuilder Keys { get; } = new StringBuilder();
    }

    private enum Token { End, BeginObject, EndObject, BeginArray, EndArray, String, Number, Literal }

    /// <summary>Reads the tokens of compact JSON as <see cref="CanopyJsonWriter"/> writes it: no whitespace, escaped texts.</summary>
    private sealed class Tokenizer {
        private readonly string _json;
        private readonly Stack<bool> _objects = new Stack<bool>();
        private int _position;
        private bool _expectKey;

        internal Tokenizer(string json) => _json = json;

        /// <summary>The text of the last string, number or literal, as written.</summary>
        internal string Text { get; private set; } = string.Empty;

        /// <summary>Whether the last string is an object key.</summary>
        internal bool IsKey { get; private set; }

        internal Token Next() {
            while (_position < _json.Length) {
                var c = _json[_position];
                switch (c) {
                    case ',':
                        _position++;
                        _expectKey = _objects.Count > 0 && _objects.Peek();
                        continue;
                    case ':':
                        _position++;
                        _expectKey = false;
                        continue;
                    case '{':
                        _position++;
                        _objects.Push(true);
                        _expectKey = true;
                        return Token.BeginObject;
                    case '[':
                        _position++;
                        _objects.Push(false);
                        _expectKey = false;
                        return Token.BeginArray;
                    case '}':
                    case ']':
                        _position++;
                        _objects.Pop();
                        _expectKey = false;
                        return c == '}' ? Token.EndObject : Token.EndArray;
                    case '"': {
                        var start = _position++;
                        while (_json[_position] != '"') _position += _json[_position] == '\\' ? 2 : 1;
                        _position++;
                        Text = _json.Substring(start, _position - start);
                        IsKey = _expectKey;
                        return Token.String;
                    }
                    default: {
                        var start = _position;
                        while (_position < _json.Length && _json[_position] is not (',' or ']' or '}' or ':')) _position++;
                        Text = _json.Substring(start, _position - start);
                        IsKey = false;
                        return c is 't' or 'f' or 'n' ? Token.Literal : Token.Number;
                    }
                }
            }

            return Token.End;
        }
    }
}
