/**
 * Host half of knowledge-graph.
 *
 * Composition only: create the durable store, register the model-facing tools,
 * and register the guarded browser routes. Domain logic lives in lib/graph.js,
 * persistence in lib/store.js, tools in lib/tools.js, and HTTP in lib/routes.js.
 */

import { registerKnowledgeRoutes } from './lib/routes.js'
import { createGraphStore } from './lib/store.js'
import { registerKnowledgeTools } from './lib/tools.js'
import { resolveToolWorkspace } from './lib/workspaces.js'

/** Cordis function-plugin name. */
export const name = 'knowledge-graph'

/** Host services the plugin needs: tools, workspace discovery, and the web carrier. */
export const inject = ['tools', 'webServer', 'workspaceRegistry']

/** Register the store-backed tools and browser routes on the plugin context. */
export function apply(ctx) {
  const store = createGraphStore()
  registerKnowledgeTools(ctx, {
    store,
    resolveWorkspace: exec => resolveToolWorkspace(ctx, exec),
  })
  registerKnowledgeRoutes(ctx, { store })
}
