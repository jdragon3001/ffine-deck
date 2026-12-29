#!/bin/bash
# Packs the extension into claude-deck-companion.vsix with only what macOS has (a .vsix is a zip with two
# small files describing it). The one argument is the Node.js to read package.json with.
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/extension"
cp package.json extension.js "$work/extension/"
"$1" -e '
const p = JSON.parse(fs.readFileSync("package.json")), xml = s => String(s).replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`), dir = process.argv[1];
fs.writeFileSync(`${dir}/extension.vsixmanifest`, `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata><Identity Language="en-US" Id="${xml(p.name)}" Version="${xml(p.version)}" Publisher="${xml(p.publisher)}"/>
<DisplayName>${xml(p.displayName)}</DisplayName><Description xml:space="preserve">${xml(p.description)}</Description>
<Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(p.engines.vscode)}"/><Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="${xml(p.extensionKind.join(","))}"/></Properties></Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>`);
fs.writeFileSync(`${dir}/[Content_Types].xml`, `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>`);
' "$work"
rm -f claude-deck-companion.vsix
(cd "$work" && zip -qrX out.vsix extension extension.vsixmanifest '[Content_Types].xml')
mv "$work/out.vsix" claude-deck-companion.vsix
