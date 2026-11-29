# Test fonts

These fonts are used only by the browser tests. They are not part of any CanopyX package.

- `Inter-latin.woff2`: the Latin subset of Inter, used by the visual-regression tests so screenshots do not depend on
  the fonts installed on a machine. License: `OFL.txt`.
- `Archivo-pdf-subset.ttf`: a static TrueType subset of Archivo, used by the PDF font tests to embed text outside
  WinAnsi. License: `OFL-Archivo.txt`.

`Archivo-pdf-subset.ttf` comes from `CanopyX.Html/Assets/Fonts/Archivo.woff2` with FontTools 4.55.3:

```sh
python3 -c "from fontTools.ttLib import TTFont; from fontTools.varLib import instancer
f = TTFont('CanopyX.Html/Assets/Fonts/Archivo.woff2'); f.flavor = None
instancer.instantiateVariableFont(f, {'wght': 400}).save('Archivo-static.ttf')"
pyftsubset Archivo-static.ttf --unicodes="U+0020-007E" --text="Łódź Zażółć gęślą jaźń Plzeň Győr" \
  --layout-features='' --no-hinting --drop-tables+=GDEF,GPOS,GSUB,STAT,gasp --name-IDs='*' \
  --output-file=tests/browser/fonts/Archivo-pdf-subset.ttf
```

It covers Basic Latin and the characters of the test strings, and nothing else.
