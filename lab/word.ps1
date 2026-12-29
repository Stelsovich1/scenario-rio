param([Parameter(Mandatory)][string]$Folder,[string]$ExpectedEdit='')
$ErrorActionPreference='Stop'
$directory=(Resolve-Path -LiteralPath $Folder).Path
$word=New-Object -ComObject Word.Application
try {
  $word.Visible=$false
  $word.DisplayAlerts=0
  $observed=foreach($file in @('sample.docx','roundtrip.docx')){
    $doc=$word.Documents.Open((Join-Path $directory $file),$false,$true,$false)
    try {
      $first=$doc.Paragraphs.Item(1)
      $range=$doc.Range(0,6)
      $other=$doc.Range(7,14)
      [pscustomobject]@{
        text=$doc.Content.Text
        font=$range.Font.Name; size=$range.Font.Size; bold=$range.Font.Bold; italic=$range.Font.Italic
        color=$range.Font.Color; highlight=$range.HighlightColorIndex
        nextFont=$other.Font.Name; nextSize=$other.Font.Size
        nextBold=$other.Font.Bold; nextItalic=$other.Font.Italic
        indent=$first.LeftIndent; firstLine=$first.FirstLineIndent
      }
    } finally { $doc.Close(0) }
  }
  $observed | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $directory 'word.json') -Encoding utf8
  if($ExpectedEdit){$observed[0].text=$observed[0].text.TrimEnd([char]13)+$ExpectedEdit+[char]13}
  if (($observed[0] | ConvertTo-Json) -ne ($observed[1] | ConvertTo-Json)) {throw 'Word formatting mismatch'}
  Write-Output 'Word content and formatting verified'
} finally { $word.Quit(0) }
