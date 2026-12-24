import { ProbeError } from './config.mjs'

const routes = Object.freeze({
  browse: Object.freeze({ browse: 'browse' }),
  search: Object.freeze({ search: 'search' }),
  individual: Object.freeze({ reveal_hide: 'revealHide', copy_key: 'copyKey', copy_value: 'copyValue' }),
  browser_export: Object.freeze({ download: 'download', copy_all: 'copyAll' }),
  compare: Object.freeze({ compare: 'compare' }),
  variable_write: Object.freeze({ variable_write: 'write' }),
  import: Object.freeze({ import: 'importAdditive' }),
})
const clipboardRoutes = new Set(['copyKey', 'copyValue', 'copyAll'])
const taskKeys = ['worker', 'index', 'block', 'family', 'variant']

// Internal router only. The scheduler supplies the task identity. The
// handler receives no external target, credentials, paths or resource IDs.
export function usageTaskRoute(task, { worker, clipboard }) {
  if (!task || Object.getPrototypeOf(task) !== Object.prototype ||
      Object.keys(task).length !== taskKeys.length || !taskKeys.every(key => Object.hasOwn(task, key)) ||
      !Number.isInteger(worker) || worker < 1 || worker > 5 || task.worker !== worker ||
      !Number.isInteger(task.index) || task.index < 1 || task.index > 300 ||
      task.block !== Math.ceil(task.index / 100) ||
      typeof task.family !== 'string' || typeof task.variant !== 'string' ||
      !Object.hasOwn(routes, task.family) || !Object.hasOwn(routes[task.family], task.variant) ||
      !['serial', 'disabled'].includes(clipboard) || (clipboard === 'serial' && worker !== 1)) {
    throw new ProbeError('INVALID_USAGE_TASK')
  }
  const route = routes[task.family][task.variant]
  if (clipboard === 'disabled' && clipboardRoutes.has(route)) {
    throw new ProbeError('USAGE_CLIPBOARD_UNSUPPORTED')
  }
  return route
}

export function usageDispatcher(options, handlers) {
  let active = false
  let failed = false
  return async task => {
    if (active || failed) {
      failed = true
      throw new ProbeError('USAGE_DISPATCH_STOPPED')
    }
    active = true
    try {
      const route = usageTaskRoute(task, options)
      if (!Object.hasOwn(handlers, route) || typeof handlers[route] !== 'function') {
        throw new ProbeError('INVALID_USAGE_HANDLER')
      }
      // Success requires the handler to finish all real checks. Do not
      // accept a returned promise as success until it has settled.
      await handlers[route]({ ...task })
      return { status: 'PASS', route }
    } catch (error) {
      failed = true
      throw error
    } finally {
      active = false
    }
  }
}
