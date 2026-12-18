#!/bin/sh
set -eu
root=$(pwd)
mkdir -p dist
pkg="$root/dist/$(npm pack --silent --pack-destination dist)"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
export HOME="$temp/Home Folder"
mkdir -p "$HOME" "$temp/profile"
cd "$temp/profile"
printf '{"name":"isolated","private":true}\n' > package.json
export npm_config_offline=true npm_config_cache="$temp/cache"
install_package(){
  npm install --ignore-scripts --no-audit --no-fund "$1"
  node --input-type=module -e "import {apply} from '@yulaiz/dsh-whaleport'; if (typeof apply!=='function') process.exit(1)"
}
install_package "$pkg"
src="$PWD/node_modules/@yulaiz/dsh-whaleport"
bin="$HOME/.local/bin/whaleport"
grep -q "^@modelcontextprotocol/sdk " "$src/src/mcp.cjs.LICENSE.txt"
test "$(ls -A "$src/bin")" = whaleport.mjs
for file in bin/whaleport.mjs README.md README.en.md CHANGELOG.md LICENSE docs/CLI.md docs/CLI.en.md docs/HTTP-API.md docs/HTTP-API.en.md docs/MCP.md docs/MCP.en.md docs/DEVELOPMENT.md docs/DEVELOPMENT.en.md docs/images/settings-overview.png docs/images/lane-cli.png docs/images/lane-mcp.png docs/images/lane-http.png docs/images/dispatch-in-action.png locale/zh.json locale/en.json icon.png assets/whaleport.webp; do cmp "$src/$file" "$root/$file"; done
node --input-type=module <<'NODE'
import {readFileSync} from 'node:fs'
const icon = readFileSync(new URL(import.meta.resolve('@yulaiz/dsh-whaleport/icon')))
if(icon.length > 256 * 1024 || icon.toString('ascii',1,4)!=='PNG') throw Error('Invalid icon')
for (const lang of ['zh','en']){
  const url=new URL(import.meta.resolve('@yulaiz/dsh-whaleport/locale/'+lang+'.json'))
  const {meta}=JSON.parse(readFileSync(url))
  if(meta.detail !== (lang==='zh'?'README.md':'README.en.md')) throw Error(meta.detail)
}
NODE
runtime="${DSH_PRIMARY_RUNTIME:?Set DSH_PRIMARY_RUNTIME to the desktop primary-runtime directory}/dependencies/node/bin"
link(){
  for name in cli whaleport-cli whaleport-mcp whaleport-http; do "$runtime/node" "$src/bin/whaleport.mjs" install "$name" >/dev/null; done
}
link
link
test -f "$bin"
test ! -L "$bin"
grep -qx '# whaleport-managed' "$bin"
PATH='' "$bin" --help | grep -q 'Usage: whaleport'
test "$("$bin" --version)" = "$(node -p "require('./node_modules/@yulaiz/dsh-whaleport/package.json').version")"
for name in whaleport-cli whaleport-mcp whaleport-http; do
  test -L "$HOME/.agents/skills/$name"
  diff -r "$HOME/.agents/skills/$name/" "$root/skills/$name/"
done
mkdir "$temp/update"
tar xzf "$pkg" -C "$temp/update"
(
  cd "$temp/update/package"
  node -e "const p=require('./package.json');p.version='0.1.1-test';require('fs').writeFileSync('package.json',JSON.stringify(p))"
  for name in whaleport-cli whaleport-mcp whaleport-http; do echo update-test >> "skills/$name/SKILL.md"; done
  npm pack --ignore-scripts --silent
)
install_package "$temp"/update/package/*.tgz
test "$("$bin" --version)" = 0.1.1-test
for name in whaleport-cli whaleport-mcp whaleport-http; do
  grep -q update-test "$HOME/.agents/skills/$name/SKILL.md"
done
echo '离线安装、重复安装、隔离升级通过'
shasum -a 256 "$pkg"
