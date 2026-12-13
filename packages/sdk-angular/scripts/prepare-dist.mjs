import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const packageDir = join(import.meta.dirname, '..')
const distDir = join(packageDir, 'dist')
const corePkgPath = join(packageDir, '..', 'sdk-core', 'package.json')
const distPkgPath = join(distDir, 'package.json')

const corePkg = JSON.parse(readFileSync(corePkgPath, 'utf8'))
const distPkg = JSON.parse(readFileSync(distPkgPath, 'utf8'))

if (distPkg.dependencies?.['@subiza/core'] === 'workspace:*') {
  distPkg.dependencies['@subiza/core'] = `^${corePkg.version}`
}

// dist/ is the publish root, so strip monorepo-root files/directory overrides
// that ng-packagr copied from packages/sdk-angular/package.json.
delete distPkg.files
if (distPkg.publishConfig && 'directory' in distPkg.publishConfig) {
  delete distPkg.publishConfig.directory
}

writeFileSync(distPkgPath, `${JSON.stringify(distPkg, null, 2)}\n`, 'utf8')
copyFileSync(join(packageDir, 'LICENSE'), join(distDir, 'LICENSE'))
