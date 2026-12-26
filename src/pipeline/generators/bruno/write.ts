import fs from '../../../utils/filesystem'
import path from 'path'
import type { BrunoArtifact } from './plugin'
import { writeDirectoryArtifact } from '../../utils/writeDirectoryArtifact'

export function writeBrunoCollection(artifact: BrunoArtifact, destination: string): void {
  for (const file of Object.keys(artifact.files)) {
    if (path.isAbsolute(file) || path.win32.isAbsolute(file) || file.split(/[\\/]/).includes('..'))
      throw new Error('Invalid Bruno artifact path: ' + file)
  }
  writeDirectoryArtifact(destination, 'Bruno', directory => {
    for (const [file, content] of Object.entries(artifact.files)) {
      fs.outputFileSync(path.join(directory, file), content)
    }
  })
}
