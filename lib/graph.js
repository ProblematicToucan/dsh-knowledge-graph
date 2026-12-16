/** Pure graph model, validation, and operations shared by tools and routes. */

import { randomUUID } from 'node:crypto'
import { KnowledgeError, invalid, notFound } from './errors.js'
import { CONFIDENCES, KINDS, MAX_DETAIL, MAX_EVIDENCE, MAX_NODES_PER_RECORD, MAX_SUMMARY, RELATIONS, SOURCES } from './schema.js'
import { isRecord, owns, readEnum, readNodeId, readPatchEnum, readPatchText, readTags, readText, rejectUnknown } from './input.js'

/** Validate the creation fields of one node. */
function nodeFieldsForCreate(input, label) {
  if (!isRecord(input)) throw invalid(`${label} must be an object.`)
  rejectUnknown(input, ['kind', 'summary', 'detail', 'evidence', 'confidence', 'source', 'tags'], label)
  const fields = {
    kind: readEnum(input.kind, `${label}.kind`, KINDS, { required: true }),
    summary: readText(input.summary, `${label}.summary`, MAX_SUMMARY, { required: true }),
    source: readEnum(input.source, `${label}.source`, SOURCES) ?? 'inference',
    tags: readTags(input.tags, `${label}.tags`),
  }
  const detail = readText(input.detail, `${label}.detail`, MAX_DETAIL)
  if (detail !== undefined) fields.detail = detail
  const evidence = readText(input.evidence, `${label}.evidence`, MAX_EVIDENCE)
  if (evidence !== undefined) fields.evidence = evidence
  const confidence = readEnum(input.confidence, `${label}.confidence`, CONFIDENCES)
  if (confidence !== undefined) fields.confidence = confidence
  return fields
}

/** Validate an update patch; only present fields are returned. */
export function nodePatchFromInput(input, label) {
  if (!isRecord(input)) throw invalid(`${label} must be an object.`)
  rejectUnknown(input, ['kind', 'summary', 'detail', 'evidence', 'confidence', 'source', 'tags'], label)
  const patch = {}
  if (owns(input, 'kind')) patch.kind = readEnum(input.kind, `${label}.kind`, KINDS, { required: true })
  if (owns(input, 'summary')) patch.summary = readText(input.summary, `${label}.summary`, MAX_SUMMARY, { required: true })
  if (owns(input, 'detail')) patch.detail = readPatchText(input.detail, `${label}.detail`, MAX_DETAIL)
  if (owns(input, 'evidence')) patch.evidence = readPatchText(input.evidence, `${label}.evidence`, MAX_EVIDENCE)
  if (owns(input, 'confidence')) patch.confidence = readPatchEnum(input.confidence, `${label}.confidence`, CONFIDENCES)
  if (owns(input, 'source')) patch.source = readPatchEnum(input.source, `${label}.source`, SOURCES)
  if (owns(input, 'tags')) patch.tags = readTags(input.tags, `${label}.tags`)
  return patch
}

/** Validate the optional edges carried by one newly recorded node. */
function readLinks(value, label) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw invalid(`${label} must be an array.`)
  return value.map((raw, index) => {
    const itemLabel = `${label}[${index}]`
    if (!isRecord(raw)) throw invalid(`${itemLabel} must be an object.`)
    rejectUnknown(raw, ['rel', 'to'], itemLabel)
    return {
      rel: readEnum(raw.rel, `${itemLabel}.rel`, RELATIONS, { required: true }),
      to: readNodeId(raw.to, `${itemLabel}.to`),
    }
  })
}

/** A new empty graph. */
export function emptyGraph() {
  return { version: 1, nodes: [], edges: [], updatedAt: null }
}

/** Whether a stored graph file has the expected shape. */
export function validateStoredGraph(value, file) {
  const fail = reason => new KnowledgeError(500, 'corrupt-store', `The knowledge graph file ${file} is malformed: ${reason}`)
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) {
    throw fail('expected { version: 1, nodes: [], edges: [] }.')
  }
  const nodeIds = new Set()
  for (const node of value.nodes) {
    if (!isRecord(node) || typeof node.id !== 'string' || node.id === '') throw fail('a node has no id.')
    if (nodeIds.has(node.id)) throw fail(`duplicate node id ${node.id}.`)
    nodeIds.add(node.id)
    if (!KINDS.includes(node.kind)) throw fail(`node ${node.id} has an unknown kind.`)
    if (typeof node.summary !== 'string' || node.summary === '') throw fail(`node ${node.id} has no summary.`)
    if (!Array.isArray(node.tags) || !node.tags.every(tag => typeof tag === 'string')) throw fail(`node ${node.id} has invalid tags.`)
    if (node.sessionId !== undefined && node.sessionId !== null && typeof node.sessionId !== 'string') throw fail(`node ${node.id} has an invalid sessionId.`)
    if (typeof node.createdAt !== 'string' || typeof node.updatedAt !== 'string') throw fail(`node ${node.id} has invalid timestamps.`)
  }
  const edgeIds = new Set()
  for (const edge of value.edges) {
    if (!isRecord(edge) || typeof edge.id !== 'string' || edge.id === '') throw fail('an edge has no id.')
    if (edgeIds.has(edge.id)) throw fail(`duplicate edge id ${edge.id}.`)
    edgeIds.add(edge.id)
    if (typeof edge.from !== 'string' || typeof edge.to !== 'string') throw fail(`edge ${edge.id} has invalid endpoints.`)
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) throw fail(`edge ${edge.id} points at a missing node.`)
    if (!RELATIONS.includes(edge.rel)) throw fail(`edge ${edge.id} has an unknown relation.`)
    if (typeof edge.createdAt !== 'string') throw fail(`edge ${edge.id} has an invalid timestamp.`)
  }
  if (value.updatedAt !== undefined && value.updatedAt !== null && typeof value.updatedAt !== 'string') {
    throw fail('updatedAt must be a timestamp or null.')
  }
  return { version: 1, nodes: value.nodes, edges: value.edges, updatedAt: value.updatedAt ?? null }
}

/** Create a stored node value. */
function createNodeRecord(fields, sessionId, now) {
  const node = {
    id: `n_${randomUUID()}`,
    kind: fields.kind,
    summary: fields.summary,
    source: fields.source,
    tags: fields.tags,
    sessionId: sessionId ?? null,
    createdAt: now,
    updatedAt: now,
  }
  if (fields.detail !== undefined) node.detail = fields.detail
  if (fields.evidence !== undefined) node.evidence = fields.evidence
  if (fields.confidence !== undefined) node.confidence = fields.confidence
  return node
}

/** A timestamp strictly later than the previous one, even within one millisecond. */
function nextTimestamp(previous) {
  const now = Date.now()
  const before = typeof previous === 'string' ? Date.parse(previous) : Number.NaN
  return new Date(Number.isFinite(before) && now <= before ? before + 1 : now).toISOString()
}

/** Create a stored edge value. */
function createEdgeRecord(from, rel, to, sessionId, now) {
  return { id: `e_${randomUUID()}`, from, rel, to, sessionId: sessionId ?? null, createdAt: now }
}

/** Find a node or fail with a clear reason. */
function requireNode(graph, id, label = 'Node') {
  const node = graph.nodes.find(candidate => candidate.id === id)
  if (node === undefined) throw notFound(`${label} "${id}" was not found in this workspace's graph.`)
  return node
}

/** A compact node projection used by search results and neighbor lists. */
function compactNode(node) {
  return {
    id: node.id,
    kind: node.kind,
    summary: node.summary,
    source: node.source,
    tags: node.tags,
    ...node.confidence === undefined ? {} : { confidence: node.confidence },
    sessionId: node.sessionId,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
  }
}

/** Whether an edge connects the same ordered endpoints and relation. */
function sameEdge(edge, from, rel, to) {
  return edge.from === from && edge.rel === rel && edge.to === to
}

/** Record a batch of nodes and their optional outgoing links. */
export function recordNodesInGraph(graph, inputs, sessionId) {
  if (!Array.isArray(inputs) || inputs.length === 0) throw invalid('nodes must be a non-empty array.')
  if (inputs.length > MAX_NODES_PER_RECORD) throw invalid(`nodes may contain at most ${MAX_NODES_PER_RECORD} items.`)
  const now = new Date().toISOString()
  const prepared = inputs.map((raw, index) => {
    const label = `nodes[${index}]`
    if (!isRecord(raw)) throw invalid(`${label} must be an object.`)
    rejectUnknown(raw, ['kind', 'summary', 'detail', 'evidence', 'confidence', 'source', 'tags', 'links'], label)
    const { links, ...fieldsInput } = raw
    return { fields: nodeFieldsForCreate(fieldsInput, label), links: readLinks(links, `${label}.links`) }
  })
  const nodes = prepared.map(item => createNodeRecord(item.fields, sessionId, now))
  // New ids are generated inside this call, so a caller cannot name a node from
  // the same batch as a link target. Links must point at existing nodes.
  const knownIds = new Set(graph.nodes.map(node => node.id))
  for (let index = 0; index < prepared.length; index += 1) {
    prepared[index].links.forEach((link, linkIndex) => {
      if (!knownIds.has(link.to)) {
        throw invalid(
          `nodes[${index}].links[${linkIndex}] target "${link.to}" is not an existing node. `
          + 'Record the nodes first, then link them by id.',
        )
      }
    })
  }
  graph.nodes.push(...nodes)
  const edges = []
  const seen = new Set(graph.edges.map(edge => `${edge.from}\u0000${edge.rel}\u0000${edge.to}`))
  for (let index = 0; index < prepared.length; index += 1) {
    for (const link of prepared[index].links) {
      const key = `${nodes[index].id}\u0000${link.rel}\u0000${link.to}`
      if (seen.has(key)) continue
      seen.add(key)
      const edge = createEdgeRecord(nodes[index].id, link.rel, link.to, sessionId, now)
      graph.edges.push(edge)
      edges.push(edge)
    }
  }
  return { nodes: nodes.map(compactNode), edges }
}

/** Apply an update patch to one node, optionally refusing a stale edit. */
export function updateNodeInGraph(graph, id, patch, expectedUpdatedAt) {
  if (Object.keys(patch).length === 0) throw invalid('Provide at least one field to update beside the node id.')
  const node = requireNode(graph, id)
  if (expectedUpdatedAt !== undefined && node.updatedAt !== expectedUpdatedAt) {
    throw new KnowledgeError(
      409,
      'edit-conflict',
      'This node changed after it was loaded. Load the latest version and retry the edit.',
    )
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete node[key]
    else node[key] = value
  }
  node.updatedAt = nextTimestamp(node.updatedAt)
  return { node: compactNode(node) }
}

/** Delete nodes and edges, removing every edge incident to a deleted node. */
export function deleteGraphItems(graph, nodeIds, edgeIds) {
  if (nodeIds.length === 0 && edgeIds.length === 0) {
    throw invalid('Provide at least one node id or edge id to delete.')
  }
  const nodes = new Set(nodeIds)
  const edges = new Set(edgeIds)
  for (const id of nodes) requireNode(graph, id)
  for (const id of edges) {
    if (!graph.edges.some(edge => edge.id === id)) throw notFound(`Edge "${id}" was not found in this workspace's graph.`)
  }
  if (nodes.size > 0) graph.nodes = graph.nodes.filter(node => !nodes.has(node.id))
  const removedEdges = []
  graph.edges = graph.edges.filter(edge => {
    const removed = nodes.has(edge.from) || nodes.has(edge.to) || edges.has(edge.id)
    if (removed) removedEdges.push(edge.id)
    return !removed
  })
  return { deletedNodes: [...nodes], deletedEdges: removedEdges }
}

/** Add one directed edge, reusing an identical existing edge. */
export function linkNodesInGraph(graph, from, rel, to, sessionId) {
  if (from === to) throw invalid('An edge cannot connect a node to itself.')
  requireNode(graph, from)
  requireNode(graph, to, 'Target node')
  const existing = graph.edges.find(edge => sameEdge(edge, from, rel, to))
  if (existing !== undefined) return { edge: existing, created: false }
  const edge = createEdgeRecord(from, rel, to, sessionId, new Date().toISOString())
  graph.edges.push(edge)
  return { edge, created: true }
}

/** Remove every edge matching one ordered endpoint pair and relation. */
export function unlinkNodesInGraph(graph, from, rel, to) {
  requireNode(graph, from)
  requireNode(graph, to, 'Target node')
  const removedEdges = []
  graph.edges = graph.edges.filter(edge => {
    const removed = sameEdge(edge, from, rel, to)
    if (removed) removedEdges.push(edge.id)
    return !removed
  })
  return { removedEdges }
}

/** Remove one edge by id. */
export function deleteEdgeInGraph(graph, id) {
  const index = graph.edges.findIndex(edge => edge.id === id)
  if (index < 0) throw notFound(`Edge "${id}" was not found in this workspace's graph.`)
  graph.edges.splice(index, 1)
  return { removed: 1 }
}

/** Filter and page nodes newest first. */
export function searchNodesInGraph(graph, filters) {
  const tokens = filters.query === undefined
    ? []
    : filters.query.toLowerCase().split(/\s+/).filter(token => token !== '')
  const tag = filters.tag?.toLowerCase()
  const matching = graph.nodes.filter(node => {
    if (filters.kind !== undefined && node.kind !== filters.kind) return false
    if (tag !== undefined && !node.tags.some(candidate => candidate.toLowerCase() === tag)) return false
    if (filters.sessionId !== undefined && node.sessionId !== filters.sessionId) return false
    if (tokens.length === 0) return true
    const haystack = [node.summary, node.detail ?? '', node.evidence ?? '', ...node.tags].join('\n').toLowerCase()
    return tokens.every(token => haystack.includes(token))
  })
  matching.sort((left, right) => {
    if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? 1 : -1
    return left.id < right.id ? 1 : left.id > right.id ? -1 : 0
  })
  const page = matching.slice(filters.offset, filters.offset + filters.limit)
  return {
    nodes: page.map(compactNode),
    total: matching.length,
    offset: filters.offset,
    limit: filters.limit,
    hasMore: filters.offset + page.length < matching.length,
  }
}

/** Read one node with its incident edges and compact neighbor summaries. */
export function getNodeDetails(graph, id) {
  const node = requireNode(graph, id)
  const edges = graph.edges.filter(edge => edge.from === id || edge.to === id)
  const neighborIds = new Set()
  for (const edge of edges) neighborIds.add(edge.from === id ? edge.to : edge.from)
  const neighbors = [...neighborIds]
    .map(neighborId => graph.nodes.find(candidate => candidate.id === neighborId))
    .filter(Boolean)
    .map(compactNode)
  return { node, edges, neighbors }
}
