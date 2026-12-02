using System;
using System.IO;

namespace CanopyX.Json;

/// <summary>Encodes a single LZ4 block. The surrounding document carries the uncompressed byte count.</summary>
internal static class CanopyLz4Block {
    // Large enough for a forest-wide tree of a few hundred thousand nodes, and small enough that the decoded text stays
    // within the longest string a browser holds.
    internal const int MaxDecodedBytes = 256 * 1024 * 1024;

    // The block format uses one token per sequence, four-byte minimum matches and 16-bit little-endian offsets.
    // https://github.com/lz4/lz4/blob/dev/doc/lz4_Block_format.md
    private const int MinMatch = 4;
    private const int LastLiterals = 5;
    private const int LastMatchDistance = 12;
    private const int HashBits = 14;

    internal static string Encode(byte[] bytes) {
        using var output = new MemoryStream();
        var positions = new int[1 << HashBits];
        int anchor = 0, at = 0;
        while (at <= bytes.Length - LastMatchDistance) {
            var word = Word(bytes, at);
            var slot = (int)(unchecked(word * 2654435761u) >> (32 - HashBits));
            var previous = positions[slot] - 1;
            positions[slot] = at + 1;
            var offset = at - previous;
            if (previous < 0 || offset > ushort.MaxValue || Word(bytes, previous) != word) {
                at++;
                continue;
            }

            var end = at + MinMatch;
            while (end < bytes.Length - LastLiterals && bytes[end] == bytes[end - offset]) end++;
            var length = end - at - MinMatch;
            WriteLiterals(output, bytes, anchor, at - anchor, length);
            output.WriteByte((byte)offset);
            output.WriteByte((byte)(offset >> 8));
            WriteLength(output, length);
            at = anchor = end;
        }

        WriteLiterals(output, bytes, anchor, bytes.Length - anchor, 0);
        return Convert.ToBase64String(output.GetBuffer(), 0, (int)output.Length);
    }

    private static uint Word(byte[] bytes, int at) =>
        (uint)bytes[at] | (uint)bytes[at + 1] << 8 | (uint)bytes[at + 2] << 16 | (uint)bytes[at + 3] << 24;

    private static void WriteLiterals(Stream output, byte[] bytes, int start, int count, int match) {
        output.WriteByte((byte)((Math.Min(count, 15) << 4) | Math.Min(match, 15)));
        WriteLength(output, count);
        output.Write(bytes, start, count);
    }

    private static void WriteLength(Stream output, int length) {
        if (length < 15) return;
        var extra = length - 15;
        while (extra >= 255) {
            output.WriteByte(255);
            extra -= 255;
        }
        output.WriteByte((byte)extra);
    }
}
