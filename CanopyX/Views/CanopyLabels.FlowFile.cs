namespace CanopyX;

// The texts of file fields (the flow-file part, docs/flow-inputs.md#files).
public sealed partial class CanopyLabels {
    /// <summary>Gets or sets the button that opens the file picker of a field that takes one file. Default "Choose a file".</summary>
    public string FlowFileChoose { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the button that opens the file picker of a field that takes several files. Default "Choose files".</summary>
    public string FlowFileChooseMany { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the text beside the choose button of a field that takes one file. Default "or drop it here".</summary>
    public string FlowFileDrop { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the text beside the choose button of a field that takes several files. Default "or drop them here".</summary>
    public string FlowFileDropMany { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the accessible name of the button that removes a chosen file, including <c>{file}</c>. Default "Remove {file}".</summary>
    public string FlowFileRemove { get => Get(); set => Set(value); }
    /// <summary>Gets or sets a file on the review page, including <c>{file}</c> and <c>{size}</c>. Default "{file} ({size})".</summary>
    public string FlowFileEntry { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the message while chosen files are read; the step waits for them, including <c>{file}</c>. Default "Reading {file}…".</summary>
    public string FlowFileReading { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the message when a file is larger than the field takes, including <c>{file}</c> and <c>{max}</c>. Default "{file} is larger than {max}.".</summary>
    public string FlowFileTooLarge { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the message when a file's type is not one the field accepts, including <c>{file}</c>. Default "{file} is not a type this field accepts.".</summary>
    public string FlowFileNotAccepted { get => Get(); set => Set(value); }
    /// <summary>Gets or sets the message when the browser cannot read a chosen file, including <c>{file}</c>. Default "{file} could not be read.".</summary>
    public string FlowFileUnreadable { get => Get(); set => Set(value); }
}
