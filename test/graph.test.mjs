import test from 'node:test'
import assert from 'node:assert/strict'
import { KnowledgeError } from '../lib/errors.js'
import {
  deleteEdgeInGraph,
  deleteGraphItems,
  emptyGraph,
  getNodeDetails,
  linkNodesInGraph,
  nodePatchFromInput,
  recordNodesInGraph,
  searchNodesInGraph,
  unlinkNodesInGraph,
  updateNodeInGraph,
  validateStoredGraph,
} from '../lib/graph.js'

function populatedGraph() {
  const graph = emptyGraph()
  const first = recordNodesInGraph(graph, [
    { kind: 'goal', summary: 'Goal one', tags: ['Alpha', 'alpha', 'beta'] },
    { kind: 'intent', summary: 'Intent one' },
  ], 'session-a')
  const second = recordNodesInGraph(graph, [{
    kind: 'fact',
    summary: 'Fact alpha',
    detail: 'Detail text',
    evidence: 'Evidence line',
    confidence: 'observed',
    source: 'tool_output',
    tags: ['beta', 'gamma'],
    links: [{ rel: 'derived_from', to: first.nodes[1].id }],
  }], 'session-b')
  return {
    graph,
    goal: first.nodes[0],
    intent: first.nodes[1],
    fact: second.nodes[0],
    edge: second.edges[0],
  }
}

function search(graph, overrides = {}) {
  return searchNodesInGraph(graph, {
    query: undefined,
    kind: undefined,
    tag: undefined,
    sessionId: undefined,
    limit: 20,
    offset: 0,
    ...overrides,
  })
}

test('recordNodesInGraph stores full nodes, returns compact nodes, and validates inputs', () => {
  const { graph, goal, intent, fact, edge } = populatedGraph()

  assert.equal(goal.tags.length, 2)
  assert.deepEqual(goal.tags, ['Alpha', 'beta'])
  assert.equal(goal.detail, undefined)
  assert.equal(goal.source, 'inference')
  assert.equal(graph.nodes.find(node => node.id === fact.id).detail, 'Detail text')
  assert.equal(graph.nodes.find(node => node.id === fact.id).evidence, 'Evidence line')
  assert.equal(graph.nodes.find(node => node.id === fact.id).confidence, 'observed')
  assert.equal(graph.nodes.find(node => node.id === fact.id).source, 'tool_output')
  assert.equal(graph.nodes.length, 3)
  assert.equal(graph.edges.length, 1)
  assert.equal(edge.from, fact.id)
  assert.equal(edge.to, intent.id)
  assert.equal(edge.rel, 'derived_from')
  assert.equal(edge.sessionId, 'session-b')

  const deduped = emptyGraph()
  const base = recordNodesInGraph(deduped, [{ kind: 'intent', summary: 'Base' }], 's')
  const linked = recordNodesInGraph(deduped, [{
    kind: 'fact',
    summary: 'Linked',
    links: [
      { rel: 'yields', to: base.nodes[0].id },
      { rel: 'yields', to: base.nodes[0].id },
    ],
  }], 's')
  assert.equal(linked.edges.length, 1)
  assert.equal(deduped.edges.length, 1)

  assert.throws(() => recordNodesInGraph(emptyGraph(), [], 's'), /non-empty array/)
  assert.throws(() => recordNodesInGraph(emptyGraph(), [{ kind: 'fact' }], 's'), /summary/)
  assert.throws(() => recordNodesInGraph(emptyGraph(), [{ kind: 'wrong', summary: 'x' }], 's'), /kind/)
  assert.throws(() => recordNodesInGraph(emptyGraph(), [{ kind: 'fact', summary: 'x', bogus: 1 }], 's'), /unknown field/)
  assert.throws(
    () => recordNodesInGraph(emptyGraph(), [{ kind: 'fact', summary: 'x', links: [{ rel: 'yields', to: 'missing' }] }], 's'),
    /nodes\[0\]\.links\[0\] target "missing" is not an existing node/,
  )
})

test('updateNodeInGraph applies patches, enforces expectedUpdatedAt, and rejects empty patches', () => {
  const { graph, fact } = populatedGraph()
  const originalUpdatedAt = fact.updatedAt
  const patch = nodePatchFromInput({
    summary: 'Fact alpha v2',
    detail: '',
    confidence: null,
    tags: ['fresh'],
  }, 'patch')
  const result = updateNodeInGraph(graph, fact.id, patch, fact.updatedAt)

  assert.equal(result.node.summary, 'Fact alpha v2')
  assert.equal(result.node.detail, undefined)
  assert.equal(result.node.confidence, undefined)
  assert.deepEqual(result.node.tags, ['fresh'])
  assert.notEqual(result.node.updatedAt, originalUpdatedAt)
  assert.equal(graph.nodes.find(node => node.id === fact.id).detail, undefined)

  assert.throws(
    () => updateNodeInGraph(graph, fact.id, { summary: 'stale' }, fact.updatedAt),
    error => error instanceof KnowledgeError && error.status === 409 && error.code === 'edit-conflict',
  )
  assert.equal(graph.nodes.find(node => node.id === fact.id).summary, 'Fact alpha v2')

  assert.throws(() => updateNodeInGraph(graph, fact.id, {}), /at least one field/)
  assert.throws(() => updateNodeInGraph(graph, 'missing', { summary: 'x' }), /was not found/)
  assert.throws(() => nodePatchFromInput({ kind: 'bad' }, 'patch'), /kind/)
  assert.throws(() => nodePatchFromInput({ summary: '   ' }, 'patch'), /summary/)
  assert.throws(() => nodePatchFromInput({ summary: 'ok', extra: true }, 'patch'), /unknown field/)
})

test('links, unlinks, edge deletion, and node deletion keep the graph consistent', () => {
  const { graph, goal, intent, fact, edge } = populatedGraph()

  const linked = linkNodesInGraph(graph, intent.id, 'yields', fact.id, 'session-c')
  assert.equal(linked.created, true)
  const duplicate = linkNodesInGraph(graph, intent.id, 'yields', fact.id, 'session-c')
  assert.equal(duplicate.created, false)
  assert.equal(duplicate.edge.id, linked.edge.id)
  assert.equal(graph.edges.length, 2)

  assert.throws(() => linkNodesInGraph(graph, fact.id, 'derived_from', fact.id, 's'), /itself/)
  assert.throws(() => linkNodesInGraph(graph, 'missing', 'yields', fact.id, 's'), /was not found/)

  const unlinked = unlinkNodesInGraph(graph, intent.id, 'yields', fact.id)
  assert.deepEqual(unlinked.removedEdges, [linked.edge.id])
  assert.equal(graph.edges.length, 1)

  const deleted = deleteGraphItems(graph, [intent.id], [])
  assert.deepEqual(deleted.deletedNodes, [intent.id])
  assert.ok(deleted.deletedEdges.includes(edge.id))
  assert.equal(graph.nodes.length, 2)
  assert.equal(graph.edges.length, 0)

  assert.throws(() => deleteGraphItems(graph, ['missing'], []), /was not found/)
  assert.throws(() => deleteGraphItems(graph, [], []), /at least one/)

  const added = linkNodesInGraph(graph, goal.id, 'spawns', fact.id, 'session-c')
  const removed = deleteEdgeInGraph(graph, added.edge.id)
  assert.equal(removed.removed, 1)
  assert.throws(() => deleteEdgeInGraph(graph, added.edge.id), /was not found/)
})

test('searchNodesInGraph filters, orders newest first, paginates, and returns compact nodes', () => {
  const { graph, goal, intent, fact } = populatedGraph()
  const storedGoal = graph.nodes.find(node => node.id === goal.id)
  const storedIntent = graph.nodes.find(node => node.id === intent.id)
  const storedFact = graph.nodes.find(node => node.id === fact.id)
  storedGoal.createdAt = '2026-01-01T00:00:00.000Z'
  storedIntent.createdAt = '2026-01-02T00:00:00.000Z'
  storedFact.createdAt = '2026-01-03T00:00:00.000Z'

  const all = search(graph)
  assert.deepEqual(all.nodes.map(node => node.id), [fact.id, intent.id, goal.id])
  assert.equal(all.total, 3)
  assert.equal(all.hasMore, false)
  assert.equal(all.nodes[0].detail, undefined)

  const page = search(graph, { limit: 1, offset: 1 })
  assert.deepEqual(page.nodes.map(node => node.id), [intent.id])
  assert.equal(page.hasMore, true)

  const alpha = search(graph, { query: 'alpha' })
  assert.deepEqual(alpha.nodes.map(node => node.id), [fact.id, goal.id])

  const phrase = search(graph, { query: 'detail evidence' })
  assert.deepEqual(phrase.nodes.map(node => node.id), [fact.id])

  const byKind = search(graph, { kind: 'intent' })
  assert.deepEqual(byKind.nodes.map(node => node.id), [intent.id])

  const byTag = search(graph, { tag: 'BETA' })
  assert.deepEqual(byTag.nodes.map(node => node.id), [fact.id, goal.id])

  const bySession = search(graph, { sessionId: 'session-a' })
  assert.deepEqual(bySession.nodes.map(node => node.id), [intent.id, goal.id])

  const details = getNodeDetails(graph, fact.id)
  assert.equal(details.node.detail, 'Detail text')
  assert.equal(details.edges.length, 1)
  assert.equal(details.neighbors[0].id, intent.id)
  assert.equal(details.neighbors[0].detail, undefined)
  assert.throws(() => getNodeDetails(graph, 'missing'), /was not found/)
})

test('validateStoredGraph accepts a valid graph and rejects malformed records', () => {
  const valid = {
    version: 1,
    nodes: [{
      id: 'n1',
      kind: 'fact',
      summary: 'Stored fact',
      source: 'inference',
      tags: [],
      sessionId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }],
    edges: [],
  }
  assert.equal(validateStoredGraph(valid, 'g.json').nodes.length, 1)

  const duplicate = { ...valid, nodes: [valid.nodes[0], valid.nodes[0]] }
  assert.throws(
    () => validateStoredGraph(duplicate, 'g.json'),
    error => error instanceof KnowledgeError && error.code === 'corrupt-store',
  )

  const missingEndpoint = {
    ...valid,
    edges: [{ id: 'e1', from: 'n1', rel: 'yields', to: 'missing', createdAt: '2026-01-01T00:00:00.000Z' }],
  }
  assert.throws(
    () => validateStoredGraph(missingEndpoint, 'g.json'),
    error => error instanceof KnowledgeError && error.code === 'corrupt-store',
  )
})
