/** Durable per-workspace JSON store with serialized access. */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { KnowledgeError, invalid } from './errors.js'
import { emptyGraph, validateStoredGraph } from './graph.js'

const WORKSPACE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/

/** Directory holding one graph file per workspace in this profile's DSH home. */
export function defaultStoreDirectory() {
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME !== ''
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh')
  return join(home, 'plugin-data', 'knowledge-graph', 'workspaces')
}

/**
 * Create a graph store rooted at one directory.
 * Reads and writes for one workspace are serialized; each write is atomic.
 * @param {{ directory?: string }} [options] - directory override, mainly for tests.
 */
export function createGraphStore({ directory = defaultStoreDirectory() } = {}) {
  /** One queue per workspace so reads observe completed writes. */
  const queues = new Map()

  function assertWorkspaceId(workspaceId) {
    if (typeof workspaceId !== 'string' || !WORKSPACE_ID_PATTERN.test(workspaceId)) {
      throw invalid('workspaceId is not a valid identifier.')
    }
  }

  function graphFile(workspaceId) {
    assertWorkspaceId(workspaceId)
    return join(directory, `${workspaceId}.json`)
  }

  function enqueue(workspaceId, task) {
    const previous = queues.get(workspaceId) ?? Promise.resolve()
    const run = previous.then(task, task)
    const settled = run.then(() => undefined, () => undefined)
    queues.set(workspaceId, settled)
    void settled.then(() => {
      if (queues.get(workspaceId) === settled) queues.delete(workspaceId)
    })
    return run
  }

  async function load(workspaceId) {
    const file = graphFile(workspaceId)
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return emptyGraph()
      throw error
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new KnowledgeError(500, 'corrupt-store', `The knowledge graph file ${file} is not valid JSON.`)
    }
    return validateStoredGraph(parsed, file)
  }

  async function save(workspaceId, graph) {
    const file = graphFile(workspaceId)
    await mkdir(directory, { recursive: true })
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
    await writeFile(temporary, `${JSON.stringify(graph, null, 2)}\n`, 'utf8')
    await rename(temporary, file)
  }

  /** Read one workspace's graph; a missing file yields an empty graph. */
  function read(workspaceId) {
    return enqueue(workspaceId, () => load(workspaceId))
  }

  /** Apply one mutation and save the graph before resolving. */
  function mutate(workspaceId, operation) {
    return enqueue(workspaceId, async () => {
      const graph = await load(workspaceId)
      const result = await operation(graph)
      graph.updatedAt = new Date().toISOString()
      await save(workspaceId, graph)
      return result
    })
  }

  return { read, mutate }
}
