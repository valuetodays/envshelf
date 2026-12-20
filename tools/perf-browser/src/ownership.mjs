import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { ProbeError } from './config.mjs'

export function validId(id) {
  return Number.isSafeInteger(id) && id > 0
}

function allowedMutation({ method, path, body }) {
  const id = '[1-9][0-9]*'
  const folder = new RegExp('^/api/v1/folders/' + id + '$')
  const collection = new RegExp('^/api/v1/collections/' + id + '$')
  const nested = new RegExp('^/api/v1/folders/' + id + '/collections$')
  const name = body?.name
  const validName = typeof name === 'string' && /^[a-z0-9-]{1,128}$/.test(name)
  if (method === 'POST' && (path === '/api/v1/folders' || nested.test(path))) {
    return validName && isDeepStrictEqual(body, { name })
  }
  if (method === 'PATCH' && folder.test(path)) {
    return validName && isDeepStrictEqual(body, { name })
  }
  if (method === 'PATCH' && collection.test(path)) {
    return validName && validId(body?.folderId) && isDeepStrictEqual(body, { name, folderId: body.folderId })
  }
  if (method === 'DELETE' && folder.test(path)) {
    return isDeepStrictEqual(body, { collectionCount: 0, variableCount: 0 })
  }
  if (method === 'DELETE' && collection.test(path)) {
    return isDeepStrictEqual(body, { variableCount: 0 })
  }
  return false
}

export function workspaceRequest(request, origin, expected) {
  if (!expected || typeof expected !== 'object' || !allowedMutation(expected)) {
    return false
  }
  try {
    const url = new URL(request.url())
    return url.origin === origin && !url.search && url.pathname === expected.path &&
      request.method() === expected.method && isDeepStrictEqual(request.postDataJSON(), expected.body)
  } catch {
    return false
  }
}

// The runner has no remote-mutation CLI in this increment. The caller must
// supply an exclusive local fixture journal and a loopback target.
export function assertFixture(config, journalPath) {
  if (!['127.0.0.1', '[::1]', 'localhost'].includes(new URL(config.origin).hostname) ||
      typeof journalPath !== 'string' || !journalPath) {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
}

export async function openJournal(path, runId, origin) {
  // Exclusive creation: never overwrite an existing run. Persist intent before
  // permitting a mutation. Retain uncertain outcomes; never replay the journal.
  const file = await open(path, 'wx', 0o600)
  async function write(event) {
    await file.appendFile(JSON.stringify({ ...event, runId, at: new Date().toISOString() }) + '\n')
    await file.sync()
  }
  try {
    await write({ event: 'BEGIN', targetHash: createHash('sha256').update(origin).digest('hex') })
  } catch (error) {
    await file.close()
    throw error
  }
  return { write, close: () => file.close() }
}

export class Ownership {
  projects = new Map()
  environments = new Map()
  seenProjects = new Set()
  seenEnvironments = new Set()

  addProject(data, name) {
    if (!data || !validId(data.id) || this.seenProjects.has(data.id) ||
        data.name !== name || data.collectionCount !== 0 || data.variableCount !== 0) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    const item = { id: data.id, name }
    this.seenProjects.add(item.id)
    this.projects.set(item.id, item)
    return item
  }

  addEnvironment(data, parent, name) {
    this.project(parent)
    if (!data || !validId(data.id) || this.seenEnvironments.has(data.id) ||
        data.folderId !== parent.id || data.name !== name || data.variableCount !== 0) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    const item = { id: data.id, name, folderId: parent.id }
    this.seenEnvironments.add(item.id)
    this.environments.set(item.id, item)
    return item
  }

  project(item) {
    if (!item || this.projects.get(item.id) !== item) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    return item
  }

  environment(item, parent) {
    this.project(parent)
    if (!item || this.environments.get(item.id) !== item || item.folderId !== parent.id) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    return item
  }

  emptyProject(item) {
    this.project(item)
    if ([...this.environments.values()].some(env => env.folderId === item.id)) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
  }
}
