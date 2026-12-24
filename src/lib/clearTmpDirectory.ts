import * as Option from 'fp-ts/lib/Option'
import fs from '../utils/filesystem'

export const clearTmpDirectory = async (): Promise<Option.Option<string>> => {
  try {
    await fs.emptyDir(`${__dirname}/../../tmp/working`)
    await fs.rmdir(`${__dirname}/../../tmp/working`)
  } catch (error) {
    return Option.some(error.toString())
  }

  return Option.none
}
