import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'

const { metafile } = await build({
  entryPoints: ['mcp.js'],
  bundle: true,
  preserveSymlinks: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: 'src/mcp.cjs',
  metafile: true,
})
const packages = new Set()
for (const input of Object.keys(metafile.inputs)) {
  const dir = input.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]
  if (dir) packages.add(dir)
}
if (!packages.size) throw Error('No bundled dependencies found for license collection.')
writeFileSync(
  'src/mcp.cjs.LICENSE.txt',
  [...packages]
    .sort()
    .map((dir) => {
      const { name, version } = JSON.parse(readFileSync(dir + '/package.json'))
      return name + ' ' + version + '\n' + readFileSync(dir + '/LICENSE', 'utf8')
    })
    .join('\n\n'),
)
