// Locate the running DSH installation and profile without hard-coding a user path.
//
// Resolution order:
//   DSH_ROOT        explicit DSH package root (the folder holding its package.json)
//   process.resourcesPath   present when the script runs under Electron-as-Node
//   DSH_HOME        defaults to ~/.dsh
//   DSH_PROFILE     profile name, defaults to `desktop`

import os from 'node:os'
import path from 'node:path'

export function dshRoot() {
  if (process.env.DSH_ROOT) return process.env.DSH_ROOT
  if (process.resourcesPath) return path.join(process.resourcesPath, 'app.asar', 'dsh')
  throw new Error(
    'Cannot locate the DSH package root. Run this script with the harness binary ' +
      '(ELECTRON_RUN_AS_NODE=1 "<DSH executable>" scripts/...), or set DSH_ROOT to the ' +
      'folder that contains the DSH package.json.',
  )
}

export function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

export function profilePackage(profile = process.env.DSH_PROFILE || 'desktop') {
  return path.join(dshHome(), 'profiles', profile, 'package.json')
}

export function standardPresetPath() {
  return path.join(dshRoot(), 'node_modules', '@deepseek-ai', 'dsh-web-app', 'presets', 'standard.patch.yml')
}
