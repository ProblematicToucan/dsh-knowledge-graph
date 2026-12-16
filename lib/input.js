/** Pure validation and parsing helpers for caller-supplied values. */

import { invalid } from './errors.js'
import { DEFAULT_SEARCH_LIMIT, KINDS, MAX_SEARCH_LIMIT, MAX_TAG, MAX_TAGS } from './schema.js'

/** Whether a value is a plain JSON object. */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether an object owns a property. */
export function owns(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

/** Reject fields the operation does not understand. */
export function rejectUnknown(value, allowed, label) {
  const extras = Object.keys(value).filter(key => !allowed.includes(key))
  if (extras.length > 0) throw invalid(`${label} has unknown field(s): ${extras.join(', ')}.`)
}

/** Read a non-empty trimmed string, with an optional length ceiling. */
export function readText(value, field, max, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw invalid(`${field} is required.`)
    return undefined
  }
  if (typeof value !== 'string') throw invalid(`${field} must be a string.`)
  const text = value.trim()
  if (text.length > max) throw invalid(`${field} is longer than ${max} characters.`)
  if (text === '') {
    if (required) throw invalid(`${field} must not be empty.`)
    return undefined
  }
  return text
}

/** Read an update value where an empty string or null clears an optional field. */
export function readPatchText(value, field, max) {
  if (value === null) return null
  if (typeof value !== 'string') throw invalid(`${field} must be a string or null.`)
  const text = value.trim()
  if (text.length > max) throw invalid(`${field} is longer than ${max} characters.`)
  return text === '' ? null : text
}

/** Read a required value from an enumeration. */
export function readEnum(value, field, values, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw invalid(`${field} must be one of: ${values.join(', ')}.`)
    return undefined
  }
  if (typeof value !== 'string' || !values.includes(value)) {
    throw invalid(`${field} must be one of: ${values.join(', ')}.`)
  }
  return value
}

/** Read an optional enumeration in an update, where null clears the field. */
export function readPatchEnum(value, field, values) {
  if (value === null || value === '') return null
  return readEnum(value, field, values, { required: true })
}

/** Read a node identifier. */
export function readNodeId(value, field) {
  return readText(value, field, 200, { required: true })
}

/** Normalize a tag list; tags are unique case-insensitively and keep first spelling. */
export function readTags(value, label) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw invalid(`${label} must be an array of strings.`)
  const tags = []
  const seen = new Set()
  for (const raw of value) {
    if (typeof raw !== 'string') throw invalid(`${label} must contain only strings.`)
    const tag = raw.trim()
    if (tag === '') continue
    if (tag.length > MAX_TAG) throw invalid(`A tag in ${label} is longer than ${MAX_TAG} characters.`)
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
  }
  if (tags.length > MAX_TAGS) throw invalid(`${label} has more than ${MAX_TAGS} tags.`)
  return tags
}

/** Validate the creation fields of one node. */

export function readIdList(value, field) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw invalid(`${field} must be an array of node or edge ids.`)
  const ids = []
  const seen = new Set()
  for (const raw of value) {
    const id = readNodeId(raw, field)
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

/** Read an optional search kind without treating an empty string as a filter. */
export function readOptionalKind(value) {
  if (value === undefined || value === null || value === '') return undefined
  return readEnum(value, 'kind', KINDS, { required: true })
}

/** Read a page size. */
export function readLimit(value) {
  if (value === undefined || value === null) return DEFAULT_SEARCH_LIMIT
  if (!Number.isInteger(value) || value < 1) throw invalid('limit must be a positive integer.')
  return Math.min(value, MAX_SEARCH_LIMIT)
}

/** Read a page offset. */
export function readOffset(value) {
  if (value === undefined || value === null) return 0
  if (!Number.isInteger(value) || value < 0) throw invalid('offset must be a non-negative integer.')
  return value
}

/** Read the complete tool arguments object and reject unknown top-level fields. */
export function readArgs(args, allowed) {
  if (!isRecord(args)) throw invalid('arguments must be an object.')
  rejectUnknown(args, allowed, 'arguments')
  return args
}

