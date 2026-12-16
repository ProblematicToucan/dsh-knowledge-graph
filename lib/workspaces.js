/** Workspace discovery and descriptor helpers for the knowledge-graph plugin. */

import { KnowledgeError, invalid } from './errors.js'

/** Locate a workspace by its exact registry id. */
export function assertWorkspace(ctx, workspaceId) {
  if (typeof workspaceId !== 'string' || workspaceId === '') throw invalid('workspaceId is required.')
  const workspace = ctx.workspaceRegistry.list().find(candidate => candidate.id === workspaceId)
  if (workspace === undefined) {
    throw new KnowledgeError(404, 'workspace-not-found', `Workspace "${workspaceId}" is not registered.`)
  }
  return workspace
}

/** Public workspace descriptors for the page's selector. */
export function workspaceDescriptors(ctx) {
  return ctx.workspaceRegistry.list().map(workspace => ({
    id: workspace.id,
    title: workspace.title,
    path: workspace.path,
  }))
}

/**
 * Resolve the workspace that owns the session making a tool call.
 *
 * The workspace's session list is authoritative; a subagent session or a
 * just-created session falls back to the session working directory.
 */
export async function resolveToolWorkspace(ctx, exec) {
  const agent = exec?.agent
  const sessionId = agent?.id ?? agent?.session?.id
  if (sessionId === undefined || sessionId === null || sessionId === '') {
    throw new KnowledgeError(400, 'no-agent', 'This tool requires a session in a registered workspace.')
  }
  const workspaces = ctx.workspaceRegistry.list()
  let workspace = workspaces.find(candidate =>
    Array.isArray(candidate.sessionIds) && candidate.sessionIds.includes(sessionId))
  if (workspace === undefined) {
    let cwd
    try {
      cwd = ctx.get('workingDirectory')?.get(agent.session)
    } catch {
      cwd = undefined
    }
    if (typeof cwd !== 'string' || cwd === '') cwd = agent.session?.header?.cwd
    if (typeof cwd === 'string' && cwd !== '') {
      try {
        workspace = await ctx.workspaceRegistry.resolveByPath(cwd)
      } catch {
        workspace = undefined
      }
    }
  }
  if (workspace === undefined) {
    throw new KnowledgeError(
      409,
      'no-workspace',
      'This session is not attached to a registered workspace. Open a session from a workspace to use the knowledge graph.',
    )
  }
  return { workspace, sessionId }
}
