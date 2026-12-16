/** Model-facing knowledge tools and their schemas. */

import { invalid } from './errors.js'
import { KINDS, RELATIONS, CONFIDENCES, SOURCES, MAX_TAG } from './schema.js'
import { readArgs, readEnum, readIdList, readLimit, readNodeId, readOffset, readOptionalKind, readText } from './input.js'
import {
  deleteGraphItems,
  getNodeDetails,
  linkNodesInGraph,
  nodePatchFromInput,
  recordNodesInGraph,
  searchNodesInGraph,
  unlinkNodesInGraph,
  updateNodeInGraph,
} from './graph.js'

/** Build one registry-ready tool definition. */
function knowledgeTool({ name: toolName, description, parameters, run }) {
  return {
    name: toolName,
    description,
    parameters,
    host: 'independent',
    output: {
      schema: { type: 'object' },
      render(_args, value) {
        return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args, exec) {
      return run(args, exec)
    },
  }
}

const NODE_CREATE_PROPERTIES = {
  kind: {
    type: 'string',
    enum: KINDS,
    description: 'goal is an objective; intent is a direction to explore; fact is an observation or conclusion; finding is a confirmed result; hint is a lead.',
  },
  summary: {
    type: 'string',
    description: 'Required one-sentence conclusion; at most 4000 characters.',
  },
  detail: {
    type: 'string',
    description: 'Supporting details and related observations; at most 20000 characters.',
  },
  evidence: {
    type: 'string',
    description: 'The key evidence copied from the source; at most 4000 characters.',
  },
  confidence: {
    type: 'string',
    enum: CONFIDENCES,
    description: 'observed means seen directly in the source; inferred means concluded from it.',
  },
  source: {
    type: 'string',
    enum: SOURCES,
    description: 'Where the content came from. Defaults to inference.',
  },
  tags: {
    type: 'array',
    items: { type: 'string' },
    description: 'Short labels for filtering; at most 50 tags of 64 characters each.',
  },
}

const NODE_UPDATE_PROPERTIES = {
  kind: {
    type: 'string',
    enum: KINDS,
    description: 'New kind; omit to keep the current kind.',
  },
  summary: {
    type: 'string',
    description: 'New one-sentence conclusion; omit to keep it; at most 4000 characters; must not be empty.',
  },
  detail: {
    type: 'string',
    description: 'New supporting details; empty string or null clears the field; at most 20000 characters.',
  },
  evidence: {
    type: 'string',
    description: 'New key evidence; empty string or null clears the field; at most 4000 characters.',
  },
  confidence: {
    type: 'string',
    enum: CONFIDENCES,
    description: 'New confidence; empty string or null clears the field.',
  },
  source: {
    type: 'string',
    enum: SOURCES,
    description: 'New source; empty string or null clears the field.',
  },
  tags: {
    type: 'array',
    items: { type: 'string' },
    description: 'Replaces the whole tag list; an empty array clears it; at most 50 tags of 64 characters each.',
  },
}

const NODE_LINK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    rel: {
      type: 'string',
      enum: RELATIONS,
      description: 'spawns (upstream produced this direction), derived_from (this node came from the target intent), yields (the target produced this node), or proves (this node proves the target goal).',
    },
    to: { type: 'string', description: 'Id of an existing node in this workspace.' },
  },
  required: ['rel', 'to'],
}

export function createKnowledgeTools({ store, resolveWorkspace }) {
  return [
    knowledgeTool({
      name: 'knowledge_record',
      description:
        'Record one or more nodes in this workspace\'s shared knowledge graph. Other sessions in the same workspace can search them. '
        + 'Give every node a one-sentence summary; add detail, evidence, confidence, source, tags, and links when useful. '
        + 'Returns the created nodes with ids for later knowledge_get, knowledge_update, and knowledge_link calls.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nodes: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                ...NODE_CREATE_PROPERTIES,
                links: {
                  type: 'array',
                  items: NODE_LINK_SCHEMA,
                  description: 'Optional outgoing edges from this new node to existing nodes.',
                },
              },
              required: ['kind', 'summary'],
            },
            description: 'The nodes to add, usually one. At most 50 per call.',
          },
        },
        required: ['nodes'],
      },
      async run(args, exec) {
        const input = readArgs(args, ['nodes'])
        const { workspace, sessionId } = await resolveWorkspace(exec)
        const result = await store.mutate(workspace.id, graph => recordNodesInGraph(graph, input.nodes, sessionId))
        return { workspaceId: workspace.id, nodes: result.nodes, edges: result.edges }
      },
    }),
    knowledgeTool({
      name: 'knowledge_search',
      description:
        'Search this workspace\'s shared knowledge graph, newest first. Returns compact matches, the total count, and paging state. '
        + 'Call knowledge_get for a node\'s full fields and connections.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: {
            type: 'string',
            description: 'Words that must all appear in the summary, detail, evidence, or tags; case-insensitive. Omit to list everything.',
          },
          kind: { type: 'string', enum: KINDS, description: 'Only nodes of this kind.' },
          tag: { type: 'string', description: 'Only nodes carrying this tag, ignoring case.' },
          sessionId: { type: 'string', description: 'Only nodes recorded by this session id.' },
          limit: { type: 'integer', description: 'Page size; default 20, maximum 100.' },
          offset: { type: 'integer', description: 'Number of newest matching nodes to skip; default 0.' },
        },
      },
      async run(args, exec) {
        const input = readArgs(args, ['query', 'kind', 'tag', 'sessionId', 'limit', 'offset'])
        const filters = {
          query: readText(input.query, 'query', 500),
          kind: readOptionalKind(input.kind),
          tag: readText(input.tag, 'tag', MAX_TAG),
          sessionId: readText(input.sessionId, 'sessionId', 200),
          limit: readLimit(input.limit),
          offset: readOffset(input.offset),
        }
        const { workspace } = await resolveWorkspace(exec)
        const graph = await store.read(workspace.id)
        return { workspaceId: workspace.id, ...searchNodesInGraph(graph, filters) }
      },
    }),
    knowledgeTool({
      name: 'knowledge_get',
      description:
        'Read one knowledge node with its full fields, incident edges, and neighbor summaries.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', description: 'The node id returned by knowledge_record or knowledge_search.' },
        },
        required: ['id'],
      },
      async run(args, exec) {
        const input = readArgs(args, ['id'])
        const id = readNodeId(input.id, 'id')
        const { workspace } = await resolveWorkspace(exec)
        const graph = await store.read(workspace.id)
        const details = getNodeDetails(graph, id)
        return { workspaceId: workspace.id, ...details }
      },
    }),
    knowledgeTool({
      name: 'knowledge_update',
      description:
        'Change fields of one knowledge node. Only the supplied fields change. Empty strings or null clear optional detail, evidence, confidence, or source; tags replace the whole tag list. '
        + 'Use knowledge_link for connections and knowledge_delete to remove nodes. '
        + 'Pass expectedUpdatedAt from the latest knowledge_get to fail instead of overwriting a concurrent change.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', description: 'The node to change.' },
          expectedUpdatedAt: {
            type: 'string',
            description: 'Optional updatedAt from the latest knowledge_get; when supplied, the update fails if the node changed after that value.',
          },
          ...NODE_UPDATE_PROPERTIES,
        },
        required: ['id'],
      },
      async run(args, exec) {
        const input = readArgs(args, ['id', 'expectedUpdatedAt', 'kind', 'summary', 'detail', 'evidence', 'confidence', 'source', 'tags'])
        const id = readNodeId(input.id, 'id')
        const expectedUpdatedAt = readText(input.expectedUpdatedAt, 'expectedUpdatedAt', 64)
        const { id: _id, expectedUpdatedAt: _expectedUpdatedAt, ...rawPatch } = input
        const patch = nodePatchFromInput(rawPatch, 'arguments')
        const { workspace } = await resolveWorkspace(exec)
        const result = await store.mutate(
          workspace.id,
          graph => updateNodeInGraph(graph, id, patch, expectedUpdatedAt),
        )
        return { workspaceId: workspace.id, node: result.node }
      },
    }),
    knowledgeTool({
      name: 'knowledge_link',
      description:
        'Add or remove a directed edge between two knowledge nodes. Set action to remove to delete every edge matching the same endpoints and relation.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          from: { type: 'string', description: 'Source node id.' },
          rel: {
            type: 'string',
            enum: RELATIONS,
            description: 'spawns, derived_from, yields, or proves.',
          },
          to: { type: 'string', description: 'Target node id.' },
          action: {
            type: 'string',
            enum: ['add', 'remove'],
            default: 'add',
            description: 'add creates the edge; remove deletes matching edges. Defaults to add.',
          },
        },
        required: ['from', 'rel', 'to'],
      },
      async run(args, exec) {
        const input = readArgs(args, ['from', 'rel', 'to', 'action'])
        const from = readNodeId(input.from, 'from')
        const rel = readEnum(input.rel, 'rel', RELATIONS, { required: true })
        const to = readNodeId(input.to, 'to')
        const action = input.action === undefined
          ? 'add'
          : readEnum(input.action, 'action', ['add', 'remove'], { required: true })
        const { workspace, sessionId } = await resolveWorkspace(exec)
        if (action === 'remove') {
          const result = await store.mutate(workspace.id, graph => unlinkNodesInGraph(graph, from, rel, to))
          return { workspaceId: workspace.id, from, rel, to, removedEdges: result.removedEdges }
        }
        const result = await store.mutate(workspace.id, graph => linkNodesInGraph(graph, from, rel, to, sessionId))
        return { workspaceId: workspace.id, edge: result.edge, created: result.created }
      },
    }),
    knowledgeTool({
      name: 'knowledge_delete',
      description:
        'Permanently delete knowledge nodes and/or edges from this workspace\'s graph. Deleting a node also deletes every edge incident to it. Deleted items cannot be recovered.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nodeIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Node ids to delete.',
          },
          edgeIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Edge ids to delete.',
          },
        },
      },
      async run(args, exec) {
        const input = readArgs(args, ['nodeIds', 'edgeIds'])
        const nodeIds = readIdList(input.nodeIds, 'nodeIds')
        const edgeIds = readIdList(input.edgeIds, 'edgeIds')
        if (nodeIds.length === 0 && edgeIds.length === 0) {
          throw invalid('Provide at least one node id or edge id to delete.')
        }
        const { workspace } = await resolveWorkspace(exec)
        const result = await store.mutate(workspace.id, graph => deleteGraphItems(graph, nodeIds, edgeIds))
        return { workspaceId: workspace.id, ...result }
      },
    }),
  ]
}

export function registerKnowledgeTools(ctx, options) {
  for (const tool of createKnowledgeTools(options)) {
    ctx.tools.register(tool)
  }
}
