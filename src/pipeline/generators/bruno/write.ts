import fs from '../../../utils/filesystem'
import path from 'path'
import type { BrunoArtifact } from './plugin'

export function writeBrunoCollection(artifact: BrunoArtifact, destination: string): void {
  if (fs.existsSync(destination) && fs.readdirSync(destination).length)
    throw new Error('Bruno output directory must be empty: ' + destination)
  for (const file of Object.keys(artifact.files)) {
    if (path.isAbsolute(file) || path.win32.isAbsolute(file) || file.split(/[\\/]/).includes('..'))
      throw new Error('Invalid Bruno artifact path: ' + file)
  }
  for (const [file, content] of Object.entries(artifact.files)) {
    fs.outputFileSync(path.join(destination, file), content)
  }
}
