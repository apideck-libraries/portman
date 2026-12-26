import fs from '../../../utils/filesystem'
import type { OutputArtifact } from '../../core/model'

export const jsonArtifact: OutputArtifact = {
  extension: () => '.json',
  write: async (data, destination) => {
    await fs.outputJson(destination, data, { spaces: 2 })
  }
}

export const textArtifact: OutputArtifact = {
  extension: () => '.http',
  write: async (data, destination) => {
    await fs.outputFile(destination, data as string)
  }
}
