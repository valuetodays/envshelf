import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { ProbeError } from './config.mjs'

export const IMPORT_CONTENT = 'PERF_IMPORT_Z=synthetic-中文\nPERF_IMPORT_A=\n'

export function validId(id) {
  return Number.isSafeInteger(id) && id > 0
}

function allowedMutation({ method, path, body }) {
  const id = '[1-9][0-9]*'
  const tokenName = body?.name
  if (method === 'POST' && path === '/api/v1/tokens') {
    return typeof tokenName === 'string' && /^perf-[a-f0-9-]{36}-token$/.test(tokenName) &&
      Array.isArray(body?.collectionIds) && body.collectionIds.length === 1 && validId(body.collectionIds[0]) &&
      isDeepStrictEqual(body, { name: tokenName, expiresAt: null, collectionIds: body.collectionIds,
        ipWhitelist: { enabled: false, entries: [] } })
  }
  const token = new RegExp('^/api/v1/tokens/' + id + '$')
  const revoke = new RegExp('^/api/v1/tokens/' + id + '/revoke$')
  if ((method === 'POST' && revoke.test(path)) || (method === 'DELETE' && token.test(path))) {
    return validId(body?.revision) && isDeepStrictEqual(body, { revision: body.revision })
  }
  const folder = new RegExp('^/api/v1/folders/' + id + '$')
  const compare = new RegExp('^/api/v1/folders/' + id + '/compare$')
  if (method === 'POST' && compare.test(path)) {
    return Array.isArray(body?.ids) && body.ids.length === 2 && body.ids.every(validId) &&
      body.ids[0] !== body.ids[1] && isDeepStrictEqual(body, { ids: body.ids })
  }
  const collection = new RegExp('^/api/v1/collections/' + id + '$')
  const nested = new RegExp('^/api/v1/folders/' + id + '/collections$')
  const variable = new RegExp('^/api/v1/variables/' + id + '$')
  const createVariable = new RegExp('^/api/v1/collections/' + id + '/variables$')
  const bulkDelete = new RegExp('^/api/v1/collections/' + id + '/variables/bulk-delete$')
  const revealVariable = new RegExp('^/api/v1/variables/' + id + '/reveal$')
  const preview = new RegExp('^/api/v1/collections/' + id + '/import/preview$')
  const apply = new RegExp('^/api/v1/collections/' + id + '/import/apply$')
  const exportPath = new RegExp('^/api/v1/collections/' + id + '/export$')
  if (method === 'GET' && exportPath.test(path)) {
    return body === null
  }
  if (method === 'POST' && preview.test(path)) {
    return isDeepStrictEqual(body, { mode: 'merge_overwrite', content: IMPORT_CONTENT })
  }
  if (method === 'POST' && apply.test(path)) {
    return typeof body?.previewToken === 'string' && /^espt_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.previewToken) &&
      body.previewToken.length <= 2048 &&
      isDeepStrictEqual(body, { mode: 'merge_overwrite', content: IMPORT_CONTENT, previewToken: body.previewToken })
  }
  const key = body?.key
  const remark = body?.remark
  const value = body?.value
  const validKey = typeof key === 'string' && /^PERF_[A-Z0-9_]{1,64}$/.test(key)
  const validRemark = typeof remark === 'string' && Buffer.byteLength(remark) <= 256
  const validValue = typeof value === 'string' && Buffer.byteLength(value) <= 256 && !value.includes('\0')
  if (method === 'POST' && createVariable.test(path)) {
    return validKey && validRemark && validValue && isDeepStrictEqual(body, { key, remark, value })
  }
  if (method === 'PATCH' && variable.test(path)) {
    return (validKey && validRemark && isDeepStrictEqual(body, { key, remark })) ||
      (validValue && isDeepStrictEqual(body, { value }))
  }
  if (method === 'POST' && revealVariable.test(path)) {
    return ['reveal', 'edit', 'copy'].includes(body?.purpose) && isDeepStrictEqual(body, { purpose: body.purpose })
  }
  if (method === 'POST' && bulkDelete.test(path)) {
    return Array.isArray(body?.ids) && body.ids.length === 1 && validId(body.ids[0]) &&
      isDeepStrictEqual(body, { ids: body.ids })
  }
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

// Fixture mode stays loopback-only. Deployment mode requires separate explicit authorization.
export function assertFixture(config, journalPath) {
  if (!['127.0.0.1', '[::1]', 'localhost'].includes(new URL(config.origin).hostname) ||
      typeof journalPath !== 'string' || !journalPath) {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
}

// Bind authorization to the exact parsed config object and explicit origin.
// The token is process-local and cannot be constructed from JSON.
const deploymentGrants = new WeakMap()

export function authorizeDeployment(config, confirmation) {
  if (typeof confirmation !== 'string' || confirmation !== config.origin ||
      typeof config.username !== 'string' || typeof config.password !== 'string') {
    throw new ProbeError('TEST_TARGET_CONFIRMATION_REQUIRED')
  }
  const grant = Object.freeze({})
  deploymentGrants.set(grant, config)
  return grant
}

export function assertDeployment(config, journalPath, grant) {
  if (deploymentGrants.get(grant) !== config || typeof journalPath !== 'string' || !journalPath.trim()) {
    throw new ProbeError('TEST_TARGET_CONFIRMATION_REQUIRED')
  }
}

// Do not write values or remarks to the journal, even for synthetic fixtures.
export function journalIntent({ method, path, body }) {
  const { value, remark, content, previewToken, ...metadata } = body ?? {}
  return { event: 'INTENT', method, path, body: metadata,
    ...(value !== undefined ? { valueProvided: true } : {}),
    ...(remark !== undefined ? { remarkProvided: true } : {}),
    ...(content !== undefined ? { contentProvided: true } : {}),
    ...(previewToken !== undefined ? { previewTokenProvided: true } : {}) }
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
  variables = new Map()
  seenVariables = new Set()
  tokens = new Map()
  seenTokens = new Set()

  constructor(claim = () => {}) {
    this.claim = claim
  }

  addToken(data, parent, env, name) {
    this.environment(env, parent)
    if (!data || !validId(data.id) || this.seenTokens.has(data.id) || data.name !== name ||
        data.status !== 'active' || data.revision !== 1 || data.collectionCount !== 1 ||
        data.expiresAt !== null || data.ipWhitelistEnabled !== false ||
        typeof data.token !== 'string' || !/^esat_[A-Za-z0-9_-]{43}$/.test(data.token)) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    const item = { id: data.id, name, collectionId: env.id, revision: 1, status: 'active' }
    this.claim('tokens', item.id)
    this.seenTokens.add(item.id)
    this.tokens.set(item.id, item)
    return item
  }

  token(item, parent, env) {
    this.environment(env, parent)
    if (!item || this.tokens.get(item.id) !== item || item.collectionId !== env.id) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    return item
  }

  revokeToken(data, item, parent, env) {
    this.token(item, parent, env)
    if (item.status !== 'active' || !data || data.id !== item.id || data.name !== item.name ||
        data.status !== 'revoked' || data.revision !== item.revision + 1 ||
        data.collectionCount !== 1 || data.expiresAt !== null || data.ipWhitelistEnabled !== false) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    item.status = 'revoked'
    item.revision = data.revision
    return item
  }

  deleteToken(item, parent, env) {
    this.token(item, parent, env)
    if (item.status !== 'revoked') {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    this.tokens.delete(item.id)
    return item
  }

  addProject(data, name) {
    if (!data || !validId(data.id) || this.seenProjects.has(data.id) ||
        data.name !== name || data.collectionCount !== 0 || data.variableCount !== 0) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    const item = { id: data.id, name }
    this.claim('projects', item.id)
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
    this.claim('environments', item.id)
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

  addVariable(data, parent, env, key, remark) {
    this.environment(env, parent)
    if (!data || !validId(data.id) || this.seenVariables.has(data.id) ||
        data.collectionId !== env.id || data.key !== key || data.remark !== remark) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    const item = { id: data.id, key, collectionId: env.id }
    this.claim('variables', item.id)
    this.seenVariables.add(item.id)
    this.variables.set(item.id, item)
    return item
  }

  variable(item, parent, env) {
    this.environment(env, parent)
    if (!item || this.variables.get(item.id) !== item || item.collectionId !== env.id) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
    return item
  }

  emptyEnvironment(item, parent) {
    this.environment(item, parent)
    if ([...this.variables.values()].some(variable => variable.collectionId === item.id) ||
        [...this.tokens.values()].some(token => token.collectionId === item.id)) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
  }

  emptyProject(item) {
    this.project(item)
    if ([...this.environments.values()].some(env => env.folderId === item.id)) {
      throw new ProbeError('OWNERSHIP_MISMATCH')
    }
  }
}
