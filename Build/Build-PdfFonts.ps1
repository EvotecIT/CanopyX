param(
    # The variable Archivo.ttf recorded in CanopyX.Html/Assets/Fonts/font-sources.json (google/fonts).
    [Parameter(Mandatory)] [string] $Source,
    # A Python with FontTools 4.66.1, for example from `uv venv --python 3.13` and `uv pip install fonttools==4.66.1`.
    [string] $Python = 'python3',
    # Compare the built files with the committed ones instead of replacing them.
    [switch] $Check
)

# Builds the static Archivo Regular and Bold TrueType subsets that PDF exports embed when a host chooses them. The PDF
# writer lays text out by advance widths and embeds its own subset, so hinting and layout tables are left out. A fixed
# build time keeps the files byte for byte reproducible; font-sources.json records their hashes.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$fonts = Join-Path $root 'CanopyX.Html/Assets/Fonts'
$sources = Get-Content -LiteralPath (Join-Path $fonts 'font-sources.json') -Raw | ConvertFrom-Json
$expected = ($sources.fonts | Where-Object family -EQ 'Archivo').files.'Archivo.ttf'.sha256
if ((Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) { throw "$Source is not the recorded Archivo.ttf ($expected)." }
$version = & $Python -c 'import fontTools; print(fontTools.version)'
if ($version -ne '4.66.1') { throw "FontTools 4.66.1 is required; $Python has $version." }

$unicodes = 'U+0020-007E,U+00A0-024F,U+0259,U+02BB-02BC,U+02C6-02C7,U+02D8-02DD,U+1E00-1EFF,U+2000-206F,U+20A0-20CF,U+2100-214F,' +
    'U+2190-2195,U+2212,U+2215,U+2219,U+221E,U+2248,U+2260-2265,U+25CF,U+FEFF,U+FFFD'
$work = Join-Path ([IO.Path]::GetTempPath()) ('canopyx-pdf-fonts-' + [guid]::NewGuid().ToString('n'))
New-Item -ItemType Directory -Path $work | Out-Null
$env:SOURCE_DATE_EPOCH = '1767225600'
try {
    foreach ($face in @(@{ Name = 'Regular'; Weight = 400 }, @{ Name = 'Bold'; Weight = 700 })) {
        $instance = Join-Path $work ($face.Name + '-instance.ttf')
        $output = Join-Path $work ('Archivo-' + $face.Name + '.ttf')
        & $Python -m fontTools.varLib.instancer $Source "wght=$($face.Weight)" --static -q -o $instance
        if ($LASTEXITCODE -ne 0) { throw "Instancing Archivo $($face.Name) failed." }
        & $Python -m fontTools.subset $instance "--unicodes=$unicodes" --no-hinting '--layout-features=' '--drop-tables+=GSUB,GPOS,GDEF,STAT,DSIG' --no-recalc-timestamp "--output-file=$output"
        if ($LASTEXITCODE -ne 0) { throw "Subsetting Archivo $($face.Name) failed." }
        $name = 'Archivo-' + $face.Name + '.ttf'
        $hash = (Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash.ToLowerInvariant()
        $recorded = $sources.pdfFonts.files.$name.sha256
        $destination = Join-Path $fonts $name
        if ($Check) {
            if ($hash -ne $recorded) { throw "$name builds as $hash; font-sources.json records $recorded." }
            $shipped = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($shipped -ne $hash) { throw "$name ships as $shipped; the reproducible build produces $hash." }
        } else {
            Copy-Item -LiteralPath $output -Destination $destination -Force
            if ($hash -ne $recorded) { Write-Warning "$name is now $hash; update font-sources.json (it records $recorded)." }
        }
        Write-Host "$name $hash"
    }
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force
}
