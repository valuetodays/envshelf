import { open } from 'node:fs/promises'
import { parseSessionConfig, ProbeError } from './config.mjs'
import { authorizeDeployment } from './ownership.mjs'
import { workloadPlan, runDeploymentWorkload } from './workload.mjs'

const MAX_PLAN_BYTES = 8192

export function deploymentArgs(args, env) {
  const configArgs = []
  const inputs = {}
  const names = { '--plan': 'planPath', '--journal-dir': 'journalDir', '--confirm-test-target': 'confirmation' }
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index]
    if (Object.hasOwn(names, flag)) {
      const key = names[flag]
      const value = args[++index]
      if (Object.hasOwn(inputs, key) || !value?.trim() || value.startsWith('--')) {
        throw new ProbeError('INVALID_ARGUMENT')
      }
      inputs[key] = value
    } else {
      configArgs.push(flag)
      if (['--target', '--channel', '--timeout-ms'].includes(flag)) {
        configArgs.push(args[++index])
      }
    }
  }
  const config = parseSessionConfig(configArgs, env)
  if (!inputs.planPath || !inputs.journalDir) {
    throw new ProbeError('WORKLOAD_PLAN_AND_JOURNAL_REQUIRED')
  }
  const envConfirmation = env.ENVSHELF_PERF_CONFIRM_TEST_TARGET
  if (inputs.confirmation !== undefined && envConfirmation !== undefined &&
      inputs.confirmation !== envConfirmation) {
    throw new ProbeError('TEST_TARGET_CONFIRMATION_REQUIRED')
  }
  const grant = authorizeDeployment(config, inputs.confirmation ?? envConfirmation)
  return { config, grant, planPath: inputs.planPath, journalDir: inputs.journalDir }
}

async function readPlan(path) {
  let file
  try {
    file = await open(path, 'r')
    const info = await file.stat()
    if (!info.isFile() || info.size < 1 || info.size > MAX_PLAN_BYTES) {
      throw new ProbeError('INVALID_WORKLOAD_PLAN_FILE')
    }
    const buffer = Buffer.alloc(info.size + 1)
    const { bytesRead } = await file.read(buffer)
    if (bytesRead !== info.size || (await file.stat()).size !== info.size) {
      throw new ProbeError('INVALID_WORKLOAD_PLAN_FILE')
    }
    return workloadPlan(JSON.parse(buffer.subarray(0, bytesRead).toString('utf8')))
  } catch (error) {
    if (error instanceof ProbeError) {
      throw error
    }
    throw new ProbeError('INVALID_WORKLOAD_PLAN_FILE')
  } finally {
    await file?.close()
  }
}

export async function deployment(args, env, { signal, emit } = {}) {
  const { config, grant, planPath, journalDir } = deploymentArgs(args, env)
  const options = await readPlan(planPath)
  return runDeploymentWorkload(config, { journalDir, options, signal, emit }, grant)
}
