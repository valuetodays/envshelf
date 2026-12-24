import { ProbeError } from './config.mjs'

// Independent byte oracle for the current synthetic fixture alphabet only.
// Do not approximate the production serializer for arbitrary values.
export function expectedUsageDotenv(entries) {
  const seen = new Set()
  const lines = []
  for (const { item, value } of entries) {
    if (typeof item?.key !== 'string' || !/^PERF_USAGE_[0-9]{4}(?:_E[12])?$/.test(item.key) ||
        /[\r\n]/.test(item.key) || typeof value !== 'string' ||
        !/^synthetic-[12]-[0-9]{1,3}(?:-[12])?$/.test(value) || /[\r\n]/.test(value) ||
        seen.has(item.key)) {
      throw new ProbeError('USAGE_EXPORT_FIXTURE_MISMATCH')
    }
    seen.add(item.key)
    lines.push(item.key + '=' + value)
  }
  if (!lines.length) {
    throw new ProbeError('USAGE_EXPORT_FIXTURE_MISMATCH')
  }
  return Buffer.from(lines.sort().join('\n') + '\n', 'utf8')
}
