import fs from '../utils/filesystem'
import os from 'os'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'

const run = promisify(execFile)

it('honors pipeline and format in the CLI options file, with explicit flags taking precedence', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-cli-options-'))
  const root = process.cwd()
  const cli = path.join(root, 'src/index.ts')
  const env = {
    ...process.env,
    TS_NODE_PROJECT: path.join(root, 'tsconfig.json'),
    TS_NODE_TRANSPILE_ONLY: 'true'
  }
  try {
    const spec = path.join(dir, 'api.json')
    const config = path.join(dir, 'options.json')
    const output = path.join(dir, 'collection.http')
    await fs.outputJson(spec, {
      openapi: '3.0.3',
      info: { title: 'CLI test', version: '1' },
      paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } }
    })
    await fs.outputJson(config, {
      local: spec,
      output,
      pipeline: 'opencollection',
      format: 'http',
      includeTests: false,
      portmanConfigFile: path.join(root, 'portman-config.default.json'),
      postmanConfigFile: path.join(root, 'postman-config.default.json')
    })
    const args = [
      '-r',
      require.resolve('ts-node/register/transpile-only'),
      '-r',
      require.resolve('tsconfig-paths/register'),
      cli,
      '--cliOptionsFile',
      config
    ]
    await run(process.execPath, args, { cwd: dir, env, timeout: 60000 })
    expect(await fs.readFile(output, 'utf8')).toContain('GET')
    const reportPath = path.join(dir, 'conversion-report.json')
    await run(
      process.execPath,
      [...args, '--includeTests', 'true', '--conversionReport', reportPath],
      {
        cwd: dir,
        env,
        timeout: 60000
      }
    )
    const report = await fs.readJson(reportPath)
    expect(report.omittedAssertions.length).toBeGreaterThan(0)
    expect(report.issues).toContainEqual(
      expect.objectContaining({ severity: 'warning', capability: 'assertion' })
    )
    await expect(
      run(process.execPath, [...args, '--pipeline', 'v1'], {
        cwd: dir,
        env,
        timeout: 60000
      })
    ).rejects.toMatchObject({
      stderr: expect.stringContaining('v1 pipeline only supports Postman')
    })
    await expect(
      run(process.execPath, [...args, '--pipeline', 'legacy'], {
        cwd: dir,
        env,
        timeout: 60000
      })
    ).rejects.toMatchObject({
      stderr: expect.stringContaining('v1 pipeline only supports Postman')
    })
  } finally {
    await fs.remove(dir)
  }
}, 120000)
