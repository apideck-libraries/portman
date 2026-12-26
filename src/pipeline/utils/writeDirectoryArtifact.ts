import * as fs from 'fs'
import path from 'path'

// Stage the complete export beside its destination. A failed write leaves
// the destination untouched, so the next run can retry safely.
export function writeDirectoryArtifact(
  destination: string,
  label: string,
  write: (directory: string) => void
): void {
  const target = path.resolve(destination)
  const existed = fs.existsSync(target)
  if (existed && fs.readdirSync(target).length)
    throw new Error(label + ' output directory must be empty: ' + destination)
  const parent = path.dirname(target)
  fs.mkdirSync(parent, { recursive: true })
  const staging = fs.mkdtempSync(path.join(parent, '.portman-'))
  let removedEmptyTarget = false
  try {
    write(staging)
    if (existed) {
      fs.rmdirSync(target)
      removedEmptyTarget = true
    }
    fs.renameSync(staging, target)
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true })
    if (removedEmptyTarget && !fs.existsSync(target)) fs.mkdirSync(target)
    throw error
  }
}
