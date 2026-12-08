namespace CanopyX.Data;

/// <summary>A file a reader chose in a file field, read from a submission (<see cref="CanopyFlowSubmission.ReadFiles"/>).</summary>
public sealed class CanopyFlowFile {
    internal CanopyFlowFile(string name, string contentType, byte[] bytes) {
        Name = name;
        ContentType = contentType;
        Bytes = bytes;
    }

    /// <summary>Gets the file name the browser reported, without a path. Treat it as untrusted text, never as a path of its own.</summary>
    public string Name { get; }

    /// <summary>Gets the MIME type the browser reported, which may be empty: the browser's guess from the name, not a check of the content.</summary>
    public string ContentType { get; }

    /// <summary>Gets the file's bytes, decoded for this read: each <see cref="CanopyFlowSubmission.ReadFiles"/> call returns new arrays.</summary>
    public byte[] Bytes { get; }
}
