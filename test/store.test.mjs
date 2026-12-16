import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { recordNodesInGraph } from '../lib/graph.js'
import { createGraphStore, defaultStoreDirectory } from '../lib/store.js'

test('store persists mutations, serializes concurrent changes, and leaves the file unchanged on failure', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kg-store-test-'))
  try {
    const store = createGraphStore({ directory })
    assert.deepEqual(await store.read('ws-a'), {
      version: 1,
      nodes: [],
      edges: [],
      updatedAt: null,
    })

    await store.mutate('ws-a', graph => recordNodesInGraph(graph, [{ kind: 'fact', summary: 'first' }], 's'))
    const afterFirst = await store.read('ws-a')
    assert.equal(afterFirst.nodes.length, 1)
    assert.equal(afterFirst.nodes[0].summary, 'first')
    assert.equal(typeof afterFirst.updatedAt, 'string')

    const raw = JSON.parse(await readFile(join(directory, 'ws-a.json'), 'utf8'))
    assert.equal(raw.version, 1)
    assert.equal(raw.nodes.length, 1)

    const secondStore = createGraphStore({ directory })
    assert.equal((await secondStore.read('ws-a')).nodes[0].summary, 'first')

    const [one, two] = await Promise.all([
      store.mutate('ws-a', graph => recordNodesInGraph(graph, [{ kind: 'goal', summary: 'second' }], 's')),
      store.mutate('ws-a', graph => recordNodesInGraph(graph, [{ kind: 'hint', summary: 'third' }], 's')),
    ])
    assert.equal(one.nodes.length, 1)
    assert.equal(two.nodes.length, 1)
    assert.equal((await store.read('ws-a')).nodes.length, 3)

    const beforeFailure = await readFile(join(directory, 'ws-a.json'), 'utf8')
    await assert.rejects(store.mutate('ws-a', () => {
      throw new Error('operation failed')
    }), /operation failed/)
    assert.equal(await readFile(join(directory, 'ws-a.json'), 'utf8'), beforeFailure)

    await assert.rejects(store.read('../bad'), /not a valid identifier/)
    await assert.rejects(store.mutate('bad/id', () => {}), /not a valid identifier/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('store reports corrupt JSON and malformed stored graphs', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kg-store-corrupt-'))
  try {
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'broken.json'), '{not json')
    await writeFile(join(directory, 'malformed.json'), '{"version":1}')
    const store = createGraphStore({ directory })

    await assert.rejects(
      store.read('broken'),
      error => error.code === 'corrupt-store' && /not valid JSON/.test(error.message),
    )
    await assert.rejects(
      store.read('malformed'),
      error => error.code === 'corrupt-store' && /malformed/.test(error.message),
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('defaultStoreDirectory follows DSH_HOME', () => {
  const previous = process.env.DSH_HOME
  try {
    process.env.DSH_HOME = '/tmp/kg-home'
    assert.equal(
      defaultStoreDirectory(),
      join('/tmp/kg-home', 'plugin-data', 'knowledge-graph', 'workspaces'),
    )
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})
