/** Guarded HTTP routes for the browser half of knowledge-graph. */

import { KnowledgeError, invalid } from './errors.js'
import { isRecord, readEnum, readIdList, readNodeId, readText, rejectUnknown } from './input.js'
import { MAX_BODY_BYTES, RELATIONS, ROUTE_OPERATION, ROUTE_STATE } from './schema.js'
import {
  deleteEdgeInGraph,
  deleteGraphItems,
  linkNodesInGraph,
  nodePatchFromInput,
  recordNodesInGraph,
  updateNodeInGraph,
} from './graph.js'
import { assertWorkspace, workspaceDescriptors } from './workspaces.js'

export function registerKnowledgeRoutes(ctx, { store }) {
  // WebServer admits every named route before invoking its handler. The omitted
  // `auth` option defaults to required, so these routes inherit the same
  // authenticated fence as the rest of the Web UI.
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_STATE,
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        res.statusCode = 405
        res.setHeader('allow', 'GET')
        res.end()
        return
      }
      try {
        const url = new URL(req.url, 'http://localhost')
        const workspaces = workspaceDescriptors(ctx)
        const requested = url.searchParams.get('workspace')
        let workspaceId = null
        let graph = null
        if (requested !== null && requested !== '') {
          const workspace = assertWorkspace(ctx, requested)
          workspaceId = workspace.id
          graph = await store.read(workspace.id)
        }
        sendJson(res, 200, { workspaces, workspaceId, graph })
      } catch (error) {
        sendFailure(res, error)
      }
    },
  }), `knowledge-graph: GET ${ROUTE_STATE}`)

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_OPERATION,
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405
        res.setHeader('allow', 'POST')
        res.end()
        return
      }
      const essence = String(req.headers['content-type']).split(';', 1)[0]?.trim().toLowerCase()
      if (essence !== 'application/json') {
        sendJson(res, 415, { ok: false, code: 'unsupported-media-type', message: 'content-type must be application/json.' })
        return
      }
      let text
      try {
        text = await readBoundedBody(req)
      } catch {
        sendJson(res, 400, { ok: false, code: 'bad-request', message: 'The request body could not be read.' })
        return
      }
      if (text === null) {
        sendJson(res, 413, { ok: false, code: 'payload-too-large', message: 'The request body is too large.' })
        return
      }
      let body
      try {
        body = JSON.parse(text)
      } catch {
        sendJson(res, 400, { ok: false, code: 'bad-request', message: 'The request body must be JSON.' })
        return
      }
      try {
        if (!isRecord(body)) throw invalid('The request body must be a JSON object.')
        const workspace = assertWorkspace(ctx, body.workspaceId)
        const result = await runOperation(store, workspace.id, body)
        sendJson(res, 200, { ok: true, result })
      } catch (error) {
        sendFailure(res, error)
      }
    },
  }), `knowledge-graph: POST ${ROUTE_OPERATION}`)
}

async function runOperation(store, workspaceId, body) {
  const action = body.action
  switch (action) {
    case 'record': {
      rejectUnknown(body, ['workspaceId', 'action', 'nodes'], 'request')
      const result = await store.mutate(workspaceId, graph => recordNodesInGraph(graph, body.nodes, null))
      return result
    }
    case 'update': {
      rejectUnknown(body, ['workspaceId', 'action', 'id', 'patch', 'expectedUpdatedAt'], 'request')
      const id = readNodeId(body.id, 'id')
      const patch = nodePatchFromInput(body.patch, 'patch')
      const expectedUpdatedAt = readText(body.expectedUpdatedAt, 'expectedUpdatedAt', 64)
      const result = await store.mutate(
        workspaceId,
        graph => updateNodeInGraph(graph, id, patch, expectedUpdatedAt),
      )
      return result
    }
    case 'delete': {
      rejectUnknown(body, ['workspaceId', 'action', 'nodeIds', 'edgeIds'], 'request')
      const nodeIds = readIdList(body.nodeIds, 'nodeIds')
      const edgeIds = readIdList(body.edgeIds, 'edgeIds')
      const result = await store.mutate(workspaceId, graph => deleteGraphItems(graph, nodeIds, edgeIds))
      return result
    }
    case 'link': {
      rejectUnknown(body, ['workspaceId', 'action', 'from', 'rel', 'to'], 'request')
      const from = readNodeId(body.from, 'from')
      const rel = readEnum(body.rel, 'rel', RELATIONS, { required: true })
      const to = readNodeId(body.to, 'to')
      const result = await store.mutate(workspaceId, graph => linkNodesInGraph(graph, from, rel, to, null))
      return result
    }
    case 'unlink': {
      rejectUnknown(body, ['workspaceId', 'action', 'edgeId'], 'request')
      const edgeId = readNodeId(body.edgeId, 'edgeId')
      const result = await store.mutate(workspaceId, graph => deleteEdgeInGraph(graph, edgeId))
      return result
    }
    default:
      throw invalid('action must be one of: record, update, delete, link, unlink.')
  }
}

/** Send one JSON response that is never cached. */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/** Map a thrown operation failure to its response. */
function sendFailure(res, error) {
  if (error instanceof KnowledgeError) {
    sendJson(res, error.status, { ok: false, code: error.code, message: error.message })
    return
  }
  const message = error instanceof Error ? error.message : String(error)
  console.warn(`knowledge-graph: ${message}`)
  sendJson(res, 500, { ok: false, code: 'internal-error', message: `The knowledge graph operation failed: ${message}` })
}

/** Read a bounded UTF-8 JSON request body; null past the ceiling. */
async function readBoundedBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > MAX_BODY_BYTES) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size).toString('utf8')
}
