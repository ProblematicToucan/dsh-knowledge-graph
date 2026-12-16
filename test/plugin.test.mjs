import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import * as plugin from '../index.js'

const DEFAULT_WORKSPACE = {
  id: 'ws-1',
  title: 'Test workspace',
  path: '/tmp/kg-ws',
  sessionIds: ['session-1'],
}

async function setup() {
  const workspace = { ...DEFAULT_WORKSPACE, sessionIds: [...DEFAULT_WORKSPACE.sessionIds] }
  const home = await mkdtemp(join(tmpdir(), 'kg-plugin-test-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const tools = new Map()
  const routes = new Map()
  const ctx = {
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    effect(run) {
      run()
    },
    webServer: {
      register(route) {
        routes.set(route.path, route.handler)
        return () => routes.delete(route.path)
      },
    },
    // Deliberately no `connection` service: WebServer owns route admission and
    // this plugin must not call a transport-level method to reject requests.
    workspaceRegistry: {
      list: () => [workspace],
      resolveByPath: async path => (path === workspace.path ? workspace : undefined),
    },
    get(name) {
      if (name === 'workingDirectory') return { get: session => session?.header?.cwd }
      return undefined
    },
  }
  plugin.apply(ctx)
  return {
    home,
    tools,
    routes,
    workspace,
    async cleanup() {
      if (previousHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousHome
      await rm(home, { recursive: true, force: true })
    },
  }
}

async function callRoute(handler, { method = 'GET', url = '/', body, contentType = 'application/json' } = {}) {
  const payload = body === undefined
    ? []
    : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]
  const req = Readable.from(payload)
  req.method = method
  req.url = url
  req.headers = contentType === undefined ? {} : { 'content-type': contentType }
  let settle
  const done = new Promise(resolve => { settle = resolve })
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(key, value) { this.headers[key] = value },
    end(data) {
      this.body = data === undefined ? '' : String(data)
      settle()
    },
  }
  await handler(req, res)
  await done
  return {
    status: res.statusCode,
    body: res.body === '' ? null : JSON.parse(res.body),
    headers: res.headers,
  }
}

test('apply registers the six tools and two routes without a connection service', async () => {
  assert.equal(plugin.name, 'knowledge-graph')
  assert.ok(!plugin.inject.includes('connection'))
  const state = await setup()
  try {
    assert.deepEqual([...state.tools.keys()].sort(), [
      'knowledge_delete',
      'knowledge_get',
      'knowledge_link',
      'knowledge_record',
      'knowledge_search',
      'knowledge_update',
    ])
    assert.deepEqual([...state.routes.keys()].sort(), [
      '/knowledge-graph/op',
      '/knowledge-graph/state',
    ])
    for (const tool of state.tools.values()) {
      assert.equal(typeof tool.execute, 'function')
      assert.equal(typeof tool.output.render, 'function')
      assert.equal(typeof tool.description, 'string')
      assert.equal(tool.parameters.type, 'object')
      assert.equal(tool.parameters.additionalProperties, false)
    }
  } finally {
    await state.cleanup()
  }
})

test('agent tools round-trip through one workspace and reject stale edits', async () => {
  const state = await setup()
  try {
    const exec = {
      agent: { id: 'session-1', session: { header: { cwd: state.workspace.path } } },
    }
    const record = state.tools.get('knowledge_record')
    const search = state.tools.get('knowledge_search')
    const get = state.tools.get('knowledge_get')
    const update = state.tools.get('knowledge_update')
    const link = state.tools.get('knowledge_link')
    const remove = state.tools.get('knowledge_delete')

    const first = await record.execute({
      nodes: [
        { kind: 'goal', summary: 'Goal one', tags: ['alpha'] },
        { kind: 'intent', summary: 'Intent one' },
      ],
    }, exec)
    assert.equal(first.nodes.length, 2)
    const [goal, intent] = first.nodes

    const second = await record.execute({
      nodes: [{
        kind: 'fact',
        summary: 'Fact one',
        detail: 'Detail text',
        evidence: 'Evidence line',
        confidence: 'observed',
        tags: ['beta'],
        links: [{ rel: 'derived_from', to: intent.id }],
      }],
    }, exec)
    assert.equal(second.nodes.length, 1)
    assert.equal(second.nodes[0].detail, undefined)
    assert.equal(second.edges.length, 1)
    const fact = second.nodes[0]

    const found = await search.execute({ query: 'fact', limit: 10, offset: 0 }, exec)
    assert.equal(found.total, 1)
    assert.equal(found.nodes[0].id, fact.id)

    const full = await get.execute({ id: fact.id }, exec)
    assert.equal(full.node.detail, 'Detail text')
    assert.equal(full.edges.length, 1)
    assert.equal(full.neighbors[0].id, intent.id)

    const updated = await update.execute({
      id: fact.id,
      summary: 'Fact two',
      expectedUpdatedAt: fact.updatedAt,
    }, exec)
    assert.equal(updated.node.summary, 'Fact two')
    assert.notEqual(updated.node.updatedAt, fact.updatedAt)

    await assert.rejects(
      () => update.execute({ id: fact.id, summary: 'Stale write', expectedUpdatedAt: fact.updatedAt }, exec),
      /changed after it was loaded/,
    )
    const afterConflict = await get.execute({ id: fact.id }, exec)
    assert.equal(afterConflict.node.summary, 'Fact two')

    const linked = await link.execute({ from: intent.id, rel: 'yields', to: fact.id }, exec)
    assert.equal(linked.created, true)
    const duplicate = await link.execute({ from: intent.id, rel: 'yields', to: fact.id }, exec)
    assert.equal(duplicate.created, false)
    const unlinked = await link.execute({ from: intent.id, rel: 'yields', to: fact.id, action: 'remove' }, exec)
    assert.deepEqual(unlinked.removedEdges, [linked.edge.id])

    const deleted = await remove.execute({ nodeIds: [fact.id] }, exec)
    assert.deepEqual(deleted.deletedNodes, [fact.id])
    await assert.rejects(() => get.execute({ id: fact.id }, exec), /was not found/)
    assert.equal((await search.execute({ query: 'Fact' }, exec)).total, 0)
    assert.equal(goal.kind, 'goal')
  } finally {
    await state.cleanup()
  }
})

test('tools resolve a subagent workspace by working directory and refuse an orphan session', async () => {
  const state = await setup()
  try {
    const search = state.tools.get('knowledge_search')
    await state.tools.get('knowledge_record').execute({
      nodes: [{ kind: 'fact', summary: 'Workspace fact' }],
    }, { agent: { id: 'session-1', session: { header: { cwd: state.workspace.path } } } })

    const fallback = await search.execute({ query: 'workspace' }, {
      agent: { id: 'sub-agent', session: { header: { cwd: state.workspace.path } } },
    })
    assert.equal(fallback.total, 1)

    await assert.rejects(
      () => search.execute({}, {
        agent: { id: 'orphan', session: { header: { cwd: '/tmp/elsewhere' } } },
      }),
      /not attached to a registered workspace/,
    )
    await assert.rejects(() => search.execute({}, {}), /requires a session/)
  } finally {
    await state.cleanup()
  }
})

test('browser routes run the shared graph operations and validate requests', async () => {
  const state = await setup()
  try {
    const stateRoute = state.routes.get('/knowledge-graph/state')
    const operationRoute = state.routes.get('/knowledge-graph/op')

    const initial = await callRoute(stateRoute)
    assert.equal(initial.status, 200)
    assert.equal(initial.body.workspaces.length, 1)
    assert.equal(initial.body.graph, null)

    const recorded = await callRoute(operationRoute, {
      method: 'POST',
      body: {
        workspaceId: 'ws-1',
        action: 'record',
        nodes: [
          { kind: 'goal', summary: 'Goal' },
          { kind: 'fact', summary: 'Fact' },
        ],
      },
    })
    assert.equal(recorded.status, 200)
    assert.equal(recorded.body.ok, true)
    assert.equal(recorded.body.result.nodes[0].sessionId, null)
    const [goal, fact] = recorded.body.result.nodes

    const linked = await callRoute(operationRoute, {
      method: 'POST',
      body: { workspaceId: 'ws-1', action: 'link', from: fact.id, rel: 'derived_from', to: goal.id },
    })
    assert.equal(linked.body.result.created, true)
    const duplicate = await callRoute(operationRoute, {
      method: 'POST',
      body: { workspaceId: 'ws-1', action: 'link', from: fact.id, rel: 'derived_from', to: goal.id },
    })
    assert.equal(duplicate.body.result.created, false)
    const unlinked = await callRoute(operationRoute, {
      method: 'POST',
      body: { workspaceId: 'ws-1', action: 'unlink', edgeId: linked.body.result.edge.id },
    })
    assert.equal(unlinked.body.result.removed, 1)

    const updated = await callRoute(operationRoute, {
      method: 'POST',
      body: {
        workspaceId: 'ws-1',
        action: 'update',
        id: fact.id,
        patch: { summary: 'Fact edited' },
        expectedUpdatedAt: fact.updatedAt,
      },
    })
    assert.equal(updated.status, 200)
    assert.equal(updated.body.result.node.summary, 'Fact edited')
    const stale = await callRoute(operationRoute, {
      method: 'POST',
      body: {
        workspaceId: 'ws-1',
        action: 'update',
        id: fact.id,
        patch: { summary: 'Stale' },
        expectedUpdatedAt: fact.updatedAt,
      },
    })
    assert.equal(stale.status, 409)
    assert.equal(stale.body.code, 'edit-conflict')

    const deleted = await callRoute(operationRoute, {
      method: 'POST',
      body: { workspaceId: 'ws-1', action: 'delete', nodeIds: [fact.id] },
    })
    assert.deepEqual(deleted.body.result.deletedNodes, [fact.id])

    const after = await callRoute(stateRoute, { url: '/knowledge-graph/state?workspace=ws-1' })
    assert.equal(after.status, 200)
    assert.deepEqual(after.body.graph.nodes.map(node => node.id), [goal.id])

    const badAction = await callRoute(operationRoute, {
      method: 'POST',
      body: { workspaceId: 'ws-1', action: 'nope' },
    })
    assert.equal(badAction.status, 400)
    assert.equal(badAction.body.ok, false)
    assert.equal(badAction.body.code, 'invalid-input')

    const missingWorkspace = await callRoute(stateRoute, {
      url: '/knowledge-graph/state?workspace=missing',
    })
    assert.equal(missingWorkspace.status, 404)

    const wrongMethod = await callRoute(stateRoute, { method: 'POST' })
    assert.equal(wrongMethod.status, 405)
    const wrongType = await callRoute(operationRoute, {
      method: 'POST',
      body: {},
      contentType: 'text/plain',
    })
    assert.equal(wrongType.status, 415)
  } finally {
    await state.cleanup()
  }
})
