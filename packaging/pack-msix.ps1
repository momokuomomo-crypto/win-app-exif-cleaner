# MSIX を作る（win-app-csv-encoding-fix と同じ方式）
#   powershell -ExecutionPolicy Bypass -File packaging\pack-msix.ps1
# 署名しない MSIX を作る。ストア提出用はこれでよい（ストアが署名する）。
# ローカルで入れて確かめたいときは -SelfSign を付ける。
[CmdletBinding()]
param(
  [string]$Stage = 'dist-msix',
  [switch]$SelfSign
)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$sdkBin = 'C:\Program Files (x86)\Windows Kits\10\bin'
$makeappx = Get-ChildItem $sdkBin -Filter makeappx.exe -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -like '*\x64\*' } |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $makeappx) { throw 'makeappx.exe が見つからない。Windows SDK を入れること' }

$exe = 'src-tauri\target\release\win-app-exif-cleaner.exe'
if (-not (Test-Path $exe)) { throw "$exe が無い。先に npm run tauri build -- --no-bundle を実行すること" }

[xml]$manifest = Get-Content 'packaging\AppxManifest.xml' -Raw -Encoding UTF8
$version = $manifest.Package.Identity.Version
$arch    = $manifest.Package.Identity.ProcessorArchitecture
$out     = "ExifCleaner_${version}_${arch}.msix"

if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
New-Item -ItemType Directory -Path $Stage        | Out-Null
New-Item -ItemType Directory -Path "$Stage\Assets" | Out-Null

Copy-Item $exe $Stage
Copy-Item 'packaging\AppxManifest.xml' $Stage
foreach ($logo in 'StoreLogo.png', 'Square150x150Logo.png', 'Square44x44Logo.png') {
  Copy-Item (Join-Path 'src-tauri\icons' $logo) (Join-Path "$Stage\Assets" $logo)
}

# --- 表示名・説明の多言語化（MakePRI で resources.pri を作る） ---
# Microsoft 公式手順: Strings/<BCP-47>/resources.resw を置き、manifest から
# ms-resource:Resources/... で参照し、makepri createconfig -> makepri new で PRI を作る。
# https://learn.microsoft.com/en-us/windows/uwp/app-resources/using-mrt-for-converted-desktop-apps-and-games
# /dq は既定qualifierであり対応言語一覧ではない（アンダースコアはqualifier種別の区切り）。manifest先頭の en-US だけを指定する。
# 言語を足すときは、manifest の Resources と packaging/Strings/ をそろえ、下のdump両言語確認へ足すこと。
$makepri = Get-ChildItem $sdkBin -Filter makepri.exe -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -like '*\x64\*' } |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $makepri) { throw 'makepri.exe が見つからない。Windows SDK を入れること' }

Copy-Item 'packaging\Strings' $Stage -Recurse
$priWork = "$Stage-pri-work"
if (Test-Path $priWork) { Remove-Item $priWork -Recurse -Force }
New-Item -ItemType Directory -Path $priWork | Out-Null

Write-Host "makepri: $($makepri.FullName)"
& $makepri.FullName createconfig /cf "$priWork\priconfig.xml" /dq en-US /pv 10.0 /o
if ($LASTEXITCODE -ne 0) { throw "makepri createconfig が失敗した (exit $LASTEXITCODE)" }
# 既定configの<packaging>節があると既定言語以外が別PRIへ分かれ、単一resources.priに日本語が入らない
# （2026-12-16 CIで実測。Microsoft公式手順どおり<packaging>節を除いて全言語を1つのPRIへ入れる）。
[xml]$priConfig = Get-Content "$priWork\priconfig.xml" -Raw -Encoding UTF8
$priPackaging = $priConfig.SelectSingleNode('//*[local-name()="packaging"]')
if ($priPackaging) { [void]$priPackaging.ParentNode.RemoveChild($priPackaging) }
$priConfig.Save((Resolve-Path "$priWork\priconfig.xml").Path)
& $makepri.FullName new /pr $Stage /cf "$priWork\priconfig.xml" /of "$priWork\resources.pri" /mf AppX /o
if ($LASTEXITCODE -ne 0) { throw "makepri new が失敗した (exit $LASTEXITCODE)" }

# PRI に日英の表示名が入っていることを確かめてから梱包する（空のまま提出しない）
& $makepri.FullName dump /if "$priWork\resources.pri" /of "$priWork\resources" /o
if ($LASTEXITCODE -ne 0) { throw "makepri dump が失敗した (exit $LASTEXITCODE)" }
$dump = Get-Content "$priWork\resources.xml" -Raw -Encoding UTF8
$expectedValues = @('en-US', 'ja-JP', 'PackageDisplayName', 'ApplicationDisplayName', 'ApplicationDescription')
foreach ($reswFile in Get-ChildItem 'packaging\Strings' -Filter resources.resw -Recurse) {
  [xml]$resw = Get-Content $reswFile.FullName -Raw -Encoding UTF8
  $displayName = ($resw.root.data | Where-Object { $_.name -eq 'PackageDisplayName' }).value
  if (-not $displayName) { throw "$($reswFile.FullName) に PackageDisplayName がない" }
  $expectedValues += $displayName
}
foreach ($expected in $expectedValues) {
  $escaped = [System.Security.SecurityElement]::Escape($expected)
  if (-not $dump.Contains($expected) -and -not $dump.Contains($escaped)) {
    throw "resources.pri に '$expected' が入っていない"
  }
}

Copy-Item "$priWork\resources.pri" $Stage
Remove-Item "$Stage\Strings" -Recurse -Force   # resw の中身は PRI に入っている
Remove-Item $priWork -Recurse -Force

Write-Host "makeappx: $($makeappx.FullName)"
& $makeappx.FullName pack /d $Stage /p $out /o
if ($LASTEXITCODE -ne 0) { throw "makeappx が失敗した (exit $LASTEXITCODE)" }

if ($SelfSign) {
  $signtool = Get-ChildItem $sdkBin -Filter signtool.exe -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -like '*\x64\*' } |
    Sort-Object FullName -Descending | Select-Object -First 1
  if (-not $signtool) { throw 'signtool.exe が見つからない' }
  $subject = $manifest.Package.Identity.Publisher
  $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $subject } | Select-Object -First 1
  if (-not $cert) {
    $cert = New-SelfSignedCertificate -Type Custom -Subject $subject `
      -KeyUsage DigitalSignature -FriendlyName 'ExifCleaner dev' `
      -CertStoreLocation 'Cert:\CurrentUser\My' `
      -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
  }
  & $signtool.FullName sign /fd SHA256 /sha1 $cert.Thumbprint $out
  if ($LASTEXITCODE -ne 0) { throw "signtool が失敗した (exit $LASTEXITCODE)" }
}

$size = (Get-Item $out).Length / 1MB
Write-Host ("できあがり: {0} ({1:N1} MB)" -f $out, $size)
