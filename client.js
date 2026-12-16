/**
 * Browser half of knowledge-graph.
 *
 * Adds a Knowledge entry to the left sidebar and renders the workspace graph
 * page in the main column. All data changes go through the Host routes so the
 * page and the agent tools share one implementation and one store.
 */
window.__ModuleLoader__.load({
  id: '@local/knowledge-graph',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef } = React

    /** Client locale namespace owned by this package. */
    const NS = 'knowledge-graph'
    /** Sidebar panel id; the main slot uses the same key. */
    const PANEL_ID = 'knowledge-graph'
    /** Browser storage key for the selected workspace. */
    const STORAGE_KEY = 'knowledge-graph.workspace'
    /** Session filter value for nodes created in the sidebar. */
    const UI_SESSION = '__ui__'

    const KINDS = ['goal', 'intent', 'fact', 'finding', 'hint']
    const RELATIONS = ['spawns', 'derived_from', 'yields', 'proves']
    const CONFIDENCES = ['observed', 'inferred']
    const SOURCES = ['target_response', 'tool_output', 'third_party_intel', 'operator_input', 'inference']
    // These mirror lib/schema.js in the Host half. The browser bundle has no
    // module import of the Host, so keep this vocabulary in sync.

    const EMPTY_GRAPH = { version: 1, nodes: [], edges: [], updatedAt: null }

    const DICTIONARY = {
      'nav.label': 'Knowledge',
      title: 'Knowledge graph',
      subtitle: 'Facts and exploration lineage shared by every session in this workspace.',
      'count.summary': '{nodes} nodes · {links} links',
      'count.filtered': 'Showing {shown} of {total} nodes',
      'workspace.label': 'Workspace',
      'workspace.placeholder': 'No workspace',
      'workspace.emptyTitle': 'No workspaces yet',
      'workspace.emptyHint': 'Create a workspace, then open a session in it to start recording knowledge.',
      loading: 'Loading…',
      'error.load': 'The knowledge graph could not be loaded.',
      'error.loadHint': 'Check that the DSH Host is reachable, then retry.',
      'error.save': 'The change could not be saved.',
      'action.loadLatest': 'Load latest',
      'selection.hidden': 'The open details do not match the current filters.',
      'editor.discard': 'Discard the unsaved changes in this form?',
      'error.stale': 'Showing the last loaded graph; the Host could not be reached. Retrying automatically.',
      'view.label': 'View',
      'view.list': 'List',
      'view.graph': 'Graph',
      'action.refresh': 'Refresh',
      'action.addNode': 'Add node',
      'action.edit': 'Edit',
      'action.delete': 'Delete',
      'action.confirmDelete': 'Confirm delete',
      'action.cancel': 'Cancel',
      'action.save': 'Save',
      'action.clearFilters': 'Clear filters',
      'action.remove': 'Remove',
      'action.removeConnection': 'Remove connection',
      'action.addConnection': 'Add connection',
      'action.retry': 'Retry',
      'search.placeholder': 'Search summaries, details, evidence, tags',
      'filter.kind': 'Kind',
      'filter.tag': 'Tag',
      'filter.session': 'Session',
      'filter.allKinds': 'All kinds',
      'filter.allTags': 'All tags',
      'filter.allSessions': 'All sessions',
      'filter.uiSession': 'Created in sidebar',
      'filter.sessionOption': 'Session {id}',
      'list.empty': 'No nodes match these filters.',
      'list.emptyNone': 'No nodes yet.',
      'list.emptyHint': 'Ask the agent to use knowledge_record, or add a node here.',
      'list.links': '{count} links',
      'graph.aria': 'Knowledge graph',
      'graph.nodeAria': '{kind}: {summary}',
      'detail.empty': 'Select a node to inspect it.',
      'detail.emptyHint': 'Pick a row or a graph node to see its fields and connections.',
      'detail.pane': 'Node details',
      'detail.created': 'Created',
      'detail.updated': 'Updated',
      'detail.nodeId': 'Node id',
      'detail.session': 'Session',
      'detail.uiSession': 'Created in the sidebar',
      'detail.confidence': 'Confidence',
      'detail.source': 'Source',
      'detail.tags': 'Tags',
      'detail.noTags': 'No tags',
      'detail.connections': 'Connections',
      'detail.noConnections': 'No connections yet.',
      'detail.addConnection': 'Add connection',
      'detail.noOtherNodes': 'Add another node before creating a connection.',
      'detail.thisNode': 'This node',
      'detail.connectionExists': 'That connection already exists.',
      'edge.rel': 'Relation',
      'edge.to': 'Target',
      'edge.chooseTarget': 'Choose a node',
      'form.createTitle': 'New node',
      'form.editTitle': 'Edit node',
      'form.kind': 'Kind',
      'form.summary': 'Summary',
      'form.detail': 'Detail',
      'form.evidence': 'Evidence',
      'form.confidence': 'Confidence',
      'form.source': 'Source',
      'form.tags': 'Tags',
      'form.tagsHint': 'Comma-separated',
      'form.unset': 'Not set',
      'form.saving': 'Saving…',
      'delete.confirm': 'Delete this node and every connection touching it? This cannot be undone.',
      'hint.kind.goal': 'An objective to reach.',
      'hint.kind.intent': 'A direction to explore.',
      'hint.kind.fact': 'An observation or conclusion.',
      'hint.kind.finding': 'A confirmed result.',
      'hint.kind.hint': 'A lead for later exploration.',
      'hint.rel.spawns': 'Upstream produced this direction.',
      'hint.rel.derived_from': 'This node came from the target intent.',
      'hint.rel.yields': 'The target intent or direction produced this node.',
      'hint.rel.proves': 'This node proves the target goal.',
      'kind.goal': 'Goal',
      'kind.intent': 'Intent',
      'kind.fact': 'Fact',
      'kind.finding': 'Finding',
      'kind.hint': 'Hint',
      'rel.spawns': 'spawns',
      'rel.derived_from': 'derived from',
      'rel.yields': 'yields',
      'rel.proves': 'proves',
      'confidence.observed': 'Observed',
      'confidence.inferred': 'Inferred',
      'source.target_response': 'Target response',
      'source.tool_output': 'Tool output',
      'source.third_party_intel': 'Third-party intel',
      'source.operator_input': 'Operator input',
      'source.inference': 'Inference',
    }

    const STYLES = `
.kg-root{box-sizing:border-box;height:100%;overflow:auto;padding:28px 32px 56px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
.kg-root *{box-sizing:border-box}
.kg-shell{max-width:1500px;margin:0 auto}
.kg-header{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;flex-wrap:wrap;margin-bottom:20px}
.kg-title{margin:0;font-size:22px;line-height:30px;font-weight:600}
.kg-subtitle{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}
.kg-count{margin:6px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.kg-head-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.kg-field-inline{display:flex;align-items:center;gap:6px}
.kg-label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.kg-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.kg-segmented{display:inline-flex;padding:2px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l1)}
.kg-seg{height:32px;padding:0 12px;border:0;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:14px;line-height:22px;cursor:pointer}
.kg-seg[aria-pressed="true"]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.kg-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:36px;padding:0 14px;border:0;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;cursor:pointer;box-shadow:inset 0 0 0 var(--dsh-hairline-width,0.5px) var(--dsh-button-outline-color,var(--dsw-alias-border-l3))}
@media (hover:hover){.kg-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}
.kg-btn:disabled{cursor:not-allowed;opacity:.4}
.kg-btn-primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);box-shadow:none;font-weight:500}
@media (hover:hover){.kg-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}}
.kg-btn-danger{color:var(--dsw-alias-state-error-primary)}
.kg-btn-small{height:28px;padding:0 10px;font-size:12px;line-height:18px;border-radius:var(--dsw-radius-sm)}
.kg-btn-confirm{color:var(--dsw-alias-state-error-primary);box-shadow:inset 0 0 0 var(--dsh-hairline-width,0.5px) var(--dsw-alias-state-error-primary);font-weight:500}
.kg-input,.kg-select,.kg-textarea{width:100%;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);padding:6px 8px;font:inherit;font-size:13px;line-height:20px}
.kg-input,.kg-select{height:36px;padding-top:0;padding-bottom:0}
.kg-textarea{resize:vertical;min-height:60px}
.kg-search{height:36px;flex:1 1 220px;min-width:180px;max-width:360px;width:auto}
.kg-filter{width:auto;min-width:112px;max-width:190px}
.kg-workspace{width:auto;min-width:180px;max-width:340px}
.kg-btn:focus-visible,.kg-seg:focus-visible,.kg-input:focus-visible,.kg-select:focus-visible,.kg-textarea:focus-visible,.kg-row:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.kg-error{display:flex;align-items:center;gap:10px;margin-bottom:14px;padding:10px 12px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-error-primary);font-size:13px;line-height:20px;overflow-wrap:anywhere}
.kg-notice{margin-bottom:14px;padding:10px 12px;border:1px solid var(--dsw-alias-state-warn-primary);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;overflow-wrap:anywhere}
.kg-content{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:18px;align-items:start}
.kg-main{min-width:0}
.kg-aside{min-width:0}
.kg-aside:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:var(--dsw-radius-panel,12px)}
.kg-panel{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-panel,12px);padding:16px}
.kg-detail-empty{display:flex;flex-direction:column;gap:6px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}
.kg-list{display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-panel,12px);overflow:hidden}
.kg-row{display:flex;align-items:flex-start;gap:10px;width:100%;padding:12px 14px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.kg-row:last-child{border-bottom:0}
.kg-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.kg-row[aria-current="true"]{background:var(--dsw-alias-interactive-bg-hover);box-shadow:inset 3px 0 0 var(--dsw-alias-brand-primary)}
.kg-badge{flex:none;display:inline-flex;align-items:center;justify-content:center;height:20px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;color:var(--dsw-alias-label-primary);font-size:11px;line-height:18px;font-weight:500;white-space:nowrap}
.kg-row-main{display:flex;flex-direction:column;gap:4px;flex:1;min-width:0}
.kg-row-summary{font-size:14px;line-height:20px;overflow-wrap:anywhere}
.kg-row-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.kg-row-side{display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex:none;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;white-space:nowrap}
.kg-tag-list{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.kg-tag{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:4px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px;white-space:nowrap}
.kg-legend{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:6px 8px 8px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.kg-legend-item{display:inline-flex;align-items:center;gap:5px}
.kg-legend-dot{display:inline-block;width:8px;height:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:50%;background:currentColor;flex:none}
.kg-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:48px 24px;border:1px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-panel,12px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;text-align:center}
.kg-empty-title{color:var(--dsw-alias-label-primary);font-size:14px;line-height:20px;font-weight:500}
.kg-empty-action{margin-top:8px}
.kg-graph-wrap{padding:6px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-panel,12px);background:var(--dsw-alias-bg-layer-1);overflow:auto}
.kg-graph{display:block;width:100%;min-width:800px;height:auto;min-height:320px;font-family:inherit}
.kg-edge{stroke:var(--dsw-alias-border-l2);stroke-width:1.3}
.kg-edge-active{stroke:var(--dsw-alias-brand-primary);stroke-width:2}
.kg-edge-label{fill:var(--dsw-alias-label-secondary);font-size:12px;paint-order:stroke;stroke:var(--dsw-alias-bg-layer-1);stroke-width:4px;stroke-linejoin:round;pointer-events:none;user-select:none}
.kg-node{cursor:pointer;outline:none}
.kg-node-dot{fill:currentColor;stroke:var(--dsw-alias-label-secondary);stroke-width:2}
.kg-node-ring{fill:none;stroke:var(--dsw-alias-label-primary);stroke-width:2}
.kg-node:focus-visible .kg-node-dot{stroke:var(--dsw-alias-label-primary);stroke-width:2.5}
.kg-node-kind-label{fill:var(--dsw-alias-label-secondary);font-size:11px;paint-order:stroke;stroke:var(--dsw-alias-bg-layer-1);stroke-width:4px;stroke-linejoin:round;pointer-events:none;user-select:none}
.kg-node-label{fill:var(--dsw-alias-label-primary);font-size:14px;paint-order:stroke;stroke:var(--dsw-alias-bg-layer-1);stroke-width:4px;stroke-linejoin:round;pointer-events:none;user-select:none}
.kg-node-selected .kg-node-label{font-weight:600}
.kg-detail-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.kg-detail-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.kg-detail-summary{margin:0 0 12px;font-size:16px;line-height:24px;font-weight:600;overflow-wrap:anywhere}
.kg-field-block{margin:0 0 12px}
.kg-field-name{margin-bottom:2px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.kg-field-text{margin:0;font-size:13px;line-height:20px;white-space:pre-wrap;overflow-wrap:anywhere}
.kg-meta-grid{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:12px 0;font-size:12px;line-height:18px}
.kg-meta-grid dt{color:var(--dsw-alias-label-secondary)}
.kg-meta-grid dd{margin:0;overflow-wrap:anywhere}
.kg-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;line-height:16px;overflow-wrap:anywhere}
.kg-section{margin-top:18px}
.kg-section-title{margin:0 0 8px;font-size:13px;line-height:20px;font-weight:600}
.kg-muted{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.kg-warning{margin:10px 0 0;padding:8px 10px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:var(--dsw-radius-md);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
.kg-link-row{display:flex;align-items:flex-start;gap:8px;margin-bottom:8px}
.kg-link-row-main{flex:1;min-width:0;font-size:12px;line-height:18px;overflow-wrap:anywhere}
.kg-link-node{color:var(--dsw-alias-label-secondary)}
.kg-link-rel{font-weight:500}
.kg-link-form{display:flex;flex-direction:column;gap:8px}
.kg-link-form .kg-btn{align-self:flex-start}
.kg-form{display:flex;flex-direction:column;gap:10px}
.kg-form-title{margin:0 0 2px;font-size:15px;line-height:22px;font-weight:600}
.kg-form-row{display:flex;flex-direction:column;gap:4px}
.kg-tags-hint{align-self:flex-start}
.kg-hint{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.kg-form-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
.kg-kind-goal{color:var(--dsw-alias-brand-primary)}
.kg-kind-intent{color:var(--dsw-alias-state-warn-primary)}
.kg-kind-fact{color:var(--dsw-alias-state-success-primary)}
.kg-kind-finding{color:var(--dsw-alias-state-error-primary)}
.kg-kind-hint{color:var(--dsw-alias-state-idle-primary)}
.kg-badge.kg-kind-goal{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}
.kg-badge.kg-kind-intent{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-label-primary)}
.kg-badge.kg-kind-fact{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-label-primary)}
.kg-badge.kg-kind-finding{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary)}
.kg-badge.kg-kind-hint{border-color:var(--dsw-alias-state-idle-primary);color:var(--dsw-alias-label-primary)}
@media (max-width:1480px){.kg-content{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){.kg-root{padding:18px 16px 40px}.kg-row-side{display:none}.kg-header{gap:12px}}
`

    // -----------------------------------------------------------------------
    // Host API
    // -----------------------------------------------------------------------

    /** Read a response body as JSON without throwing on an empty body. */
    async function readJson(response) {
      try {
        return await response.json()
      } catch {
        return null
      }
    }

    /** One HTTP failure carrying the Host's machine code for targeted recovery. */
    function httpError(payload, status) {
      const message = payload && typeof payload.message === 'string' && payload.message !== ''
        ? payload.message
        : `HTTP ${status}`
      const error = new Error(message)
      if (payload && typeof payload.code === 'string') error.code = payload.code
      error.status = status
      return error
    }

    /** Fetch the workspace list, and one workspace's graph when requested. */
    async function fetchState(workspaceId) {
      const url = new URL('/knowledge-graph/state', window.location.origin)
      if (workspaceId) url.searchParams.set('workspace', workspaceId)
      const response = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' })
      const payload = await readJson(response)
      if (!response.ok) throw httpError(payload, response.status)
      return payload
    }

    /** Run one mutation through the Host's shared operation route. */
    async function postOperation(workspaceId, body) {
      const response = await fetch(new URL('/knowledge-graph/op', window.location.origin), {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ workspaceId, ...body }),
      })
      const payload = await readJson(response)
      if (!response.ok || !payload || payload.ok !== true) throw httpError(payload, response.status)
      return payload.result
    }

    // -----------------------------------------------------------------------
    // Small display helpers
    // -----------------------------------------------------------------------

    /** One-line error text, falling back to a localized sentence. */
    function errorMessage(error, fallback) {
      return error && typeof error.message === 'string' && error.message !== '' ? error.message : fallback
    }

    /** The first eight characters of an opaque id. */
    function shortId(id) {
      if (typeof id !== 'string') return ''
      return id.length > 8 ? id.slice(0, 8) : id
    }

    /** Trim display text with one ellipsis. */
    function truncate(text, max) {
      const value = typeof text === 'string' ? text : ''
      return value.length > max ? `${value.slice(0, max - 1)}…` : value
    }

    /** Format an ISO timestamp in the browser's locale. */
    function formatTime(value) {
      if (typeof value !== 'string' || value === '') return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
      } catch {
        return date.toLocaleString()
      }
    }

    /** Pick the remembered workspace when it still exists, else the first. */
    function pickWorkspace(workspaces, stored) {
      const list = Array.isArray(workspaces) ? workspaces : []
      return list.find(workspace => workspace.id === stored)?.id ?? list[0]?.id ?? ''
    }

    /** Whether a graph response looks like a graph. */
    function asGraph(value) {
      return value && Array.isArray(value.nodes) && Array.isArray(value.edges) ? value : EMPTY_GRAPH
    }

    /** A deterministic hash used to seed graph layout slightly differently per id. */
    function hashSeed(text) {
      let hash = 2166136261
      const value = typeof text === 'string' ? text : ''
      for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index)
        hash = Math.imul(hash, 16777619)
      }
      return hash >>> 0
    }

    /**
     * Compute a deterministic force-directed layout for the visible graph.
     *
     * The simulation is all-pairs, so cost grows quadratically with node count.
     * Large graphs fall back to fewer iterations and a weaker repulsion budget
     * so the page stays responsive instead of blocking the main thread.
     */
    function computePositions(nodes, edges) {
      const width = 1000
      const height = 640
      const count = nodes.length
      const positions = new Map()
      if (count === 0) return positions
      if (count === 1) {
        positions.set(nodes[0].id, { x: width / 2, y: height / 2 })
        return positions
      }
      const iterations = count > 250 ? 24 : count > 120 ? 60 : count > 60 ? 110 : 170
      const points = nodes.map((node, index) => {
        const angle = (2 * Math.PI * index) / count - Math.PI / 2
        const radius = Math.min(width, height) * 0.28 * (0.75 + (hashSeed(node.id) % 100) / 400)
        return {
          x: width / 2 + Math.cos(angle) * radius,
          y: height / 2 + Math.sin(angle) * radius,
        }
      })
      const byId = new Map(nodes.map((node, index) => [node.id, index]))
      const pairs = []
      for (const edge of edges) {
        const from = byId.get(edge.from)
        const to = byId.get(edge.to)
        if (from !== undefined && to !== undefined && from !== to) pairs.push([from, to])
      }
      const k = Math.sqrt((width * height) / count) * 0.55
      for (let iteration = 0; iteration < iterations; iteration += 1) {
        const fx = new Float64Array(count)
        const fy = new Float64Array(count)
        for (let i = 0; i < count; i += 1) {
          for (let j = i + 1; j < count; j += 1) {
            let dx = points[i].x - points[j].x
            let dy = points[i].y - points[j].y
            let distanceSquared = dx * dx + dy * dy
            if (distanceSquared < 1) {
              dx = ((hashSeed(`${nodes[i].id}:${nodes[j].id}`) % 1000) / 1000 - 0.5)
              dy = ((hashSeed(`${nodes[j].id}:${nodes[i].id}`) % 1000) / 1000 - 0.5)
              distanceSquared = dx * dx + dy * dy + 0.01
            }
            const distance = Math.sqrt(distanceSquared)
            const force = (k * k) / distance
            const ux = dx / distance
            const uy = dy / distance
            fx[i] += ux * force
            fy[i] += uy * force
            fx[j] -= ux * force
            fy[j] -= uy * force
          }
        }
        for (const [from, to] of pairs) {
          const dx = points[to].x - points[from].x
          const dy = points[to].y - points[from].y
          const distance = Math.sqrt(dx * dx + dy * dy) || 0.01
          const force = (distance - k * 0.9) * 0.08
          const ux = dx / distance
          const uy = dy / distance
          fx[from] += ux * force
          fy[from] += uy * force
          fx[to] -= ux * force
          fy[to] -= uy * force
        }
        for (let i = 0; i < count; i += 1) {
          fx[i] += (width / 2 - points[i].x) * 0.02
          fy[i] += (height / 2 - points[i].y) * 0.02
          const length = Math.sqrt(fx[i] * fx[i] + fy[i] * fy[i])
          const scale = length > 30 ? 30 / length : 1
          points[i].x = Math.min(width - 100, Math.max(100, points[i].x + fx[i] * scale))
          points[i].y = Math.min(height - 64, Math.max(56, points[i].y + fy[i] * scale))
        }
      }
      nodes.forEach((node, index) => positions.set(node.id, points[index]))
      return positions
    }

    // -----------------------------------------------------------------------
    // Components
    // -----------------------------------------------------------------------

    /** Sidebar glyph: three linked nodes. */
    function KnowledgeIcon({ size = 20 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
      },
      h('path', { d: 'M12 5 5.5 17M12 5l6.5 12M5.5 17h13' }),
      h('circle', { cx: 12, cy: 5, r: 2.2, fill: 'currentColor', stroke: 'none' }),
      h('circle', { cx: 5.5, cy: 17, r: 2.2, fill: 'currentColor', stroke: 'none' }),
      h('circle', { cx: 18.5, cy: 17, r: 2.2, fill: 'currentColor', stroke: 'none' }))
    }

    /** An empty-state block with optional action content. */
    function EmptyState({ title, hint, action }) {
      return h('div', { className: 'kg-empty' },
        h('div', { className: 'kg-empty-title' }, title),
        hint ? h('div', null, hint) : null,
        action ? h('div', { className: 'kg-empty-action' }, action) : null)
    }

    /** One kind pill. */
    function KindBadge({ kind, t }) {
      return h('span', { className: `kg-badge kg-kind-${kind}` }, t(`kind.${kind}`))
    }

    /** Newest-first list of the visible nodes. */
    function NodeList({ nodes, edges, selectedId, onSelect, t }) {
      return h('div', { className: 'kg-list' }, nodes.map(node => {
        const degree = edges.reduce(
          (count, edge) => count + (edge.from === node.id || edge.to === node.id ? 1 : 0),
          0,
        )
        const tags = Array.isArray(node.tags) ? node.tags : []
        return h('button', {
          key: node.id,
          type: 'button',
          className: 'kg-row',
          'aria-current': selectedId === node.id ? 'true' : undefined,
          onClick: () => onSelect(node.id),
        },
          h(KindBadge, { kind: node.kind, t }),
          h('span', { className: 'kg-row-main' },
            h('span', { className: 'kg-row-summary' }, node.summary),
            h('span', { className: 'kg-row-meta' },
              node.confidence ? h('span', null, t(`confidence.${node.confidence}`)) : null,
              tags.slice(0, 4).map(tag => h('span', { key: tag, className: 'kg-tag' }, tag)),
              tags.length > 4 ? h('span', null, `+${tags.length - 4}`) : null)),
          h('span', { className: 'kg-row-side' },
            degree > 0 ? h('span', null, t('list.links', { count: degree })) : null,
            h('span', null, formatTime(node.updatedAt))))
      }))
    }

    /** Draw the visible graph as a small SVG node-link diagram. */
    function GraphView({ nodes, edges, selectedId, onSelect, t }) {
      // The page replaces the graph object on every poll; only recompute the
      // expensive layout when a node or edge actually changed.
      // Only identity and endpoints affect the layout, so a text edit must not
      // trigger a full recomputation.
      const layoutKey = nodes.map(node => node.id).join('|')
        + `#${edges.map(edge => `${edge.from}>${edge.to}`).join('|')}`
      const positions = useMemo(() => computePositions(nodes, edges), [layoutKey])
      const width = 1000
      const height = 640

      const edgeViews = []
      for (const edge of edges) {
        const from = positions.get(edge.from)
        const to = positions.get(edge.to)
        if (!from || !to) continue
        const dx = to.x - from.x
        const dy = to.y - from.y
        const length = Math.sqrt(dx * dx + dy * dy) || 1
        const ux = dx / length
        const uy = dy / length
        const startGap = Math.min(18, length / 3)
        const endGap = Math.min(22, length / 3)
        const active = selectedId === edge.from || selectedId === edge.to
        edgeViews.push(h('g', { key: edge.id, className: 'kg-edge-group' },
          h('line', {
            x1: from.x + ux * startGap, y1: from.y + uy * startGap,
            x2: to.x - ux * endGap, y2: to.y - uy * endGap,
            className: `kg-edge${active ? ' kg-edge-active' : ''}`,
            markerEnd: active ? 'url(#kg-arrow-active)' : 'url(#kg-arrow)',
          }),
          h('text', {
            x: (from.x + to.x) / 2,
            y: (from.y + to.y) / 2 - 4,
            textAnchor: 'middle',
            className: 'kg-edge-label',
          }, t(`rel.${edge.rel}`))))
      }

      return h('div', { className: 'kg-graph-wrap' },
        h('div', { className: 'kg-legend' }, KINDS.map(kind => h('span', { key: kind, className: 'kg-legend-item' },
          h('span', { className: `kg-legend-dot kg-kind-${kind}` }),
          t(`kind.${kind}`)))),
        h('svg', {
          className: 'kg-graph',
          viewBox: `0 0 ${width} ${height}`,
          role: 'group',
          'aria-label': t('graph.aria'),
        },
          h('defs', null,
            h('marker', { id: 'kg-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
              h('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: 'var(--dsw-alias-border-l2)' })),
            h('marker', { id: 'kg-arrow-active', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
              h('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: 'var(--dsw-alias-brand-primary)' }))),
          edgeViews,
          nodes.map(node => {
            const point = positions.get(node.id)
            if (!point) return null
            const selected = selectedId === node.id
            return h('g', {
              key: node.id,
              className: `kg-node kg-kind-${node.kind}${selected ? ' kg-node-selected' : ''}`,
              transform: `translate(${point.x},${point.y})`,
              role: 'button',
              tabIndex: 0,
              'aria-label': t('graph.nodeAria', { kind: t(`kind.${node.kind}`), summary: node.summary }),
              onClick: () => onSelect(node.id),
              onKeyDown: event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelect(node.id)
                }
              },
            },
              h('title', null, node.summary),
              selected ? h('circle', { r: 24, className: 'kg-node-ring' }) : null,
              h('circle', { r: 17, className: 'kg-node-dot' }),
              h('text', {
                y: 33, x: 0, textAnchor: 'middle', className: 'kg-node-kind-label',
                style: { paintOrder: 'stroke' },
              }, t(`kind.${node.kind}`)),
              h('text', {
                y: 48, x: 0, textAnchor: 'middle', className: 'kg-node-label',
                style: { paintOrder: 'stroke' },
              }, truncate(node.summary, 26)))
          })))
    }

    /** Detail pane with fields, connections, and connection creation. */
    function NodeDetail({ node, nodes, edges, t, busy, sessionName, notice, onEdit, onDelete, onLink, onUnlink }) {
      const [confirming, setConfirming] = useState(false)
      const [relation, setRelation] = useState('derived_from')
      const [target, setTarget] = useState('')
      const [connectionNotice, setConnectionNotice] = useState('')
      const confirmRef = useRef(null)
      const deleteRef = useRef(null)
      const confirmingRef = useRef(false)
      const byId = new Map(nodes.map(candidate => [candidate.id, candidate]))
      const others = nodes.filter(candidate => candidate.id !== node.id)
      const incident = edges.filter(edge => edge.from === node.id || edge.to === node.id)
      const tags = Array.isArray(node.tags) ? node.tags : []

      const connect = async () => {
        if (!target) return
        const result = await onLink(node.id, relation, target)
        if (!result) return
        if (result.created === false) {
          setConnectionNotice(t('detail.connectionExists'))
          return
        }
        setConnectionNotice('')
        setTarget('')
      }

      const confirmDelete = async () => {
        const deleted = await onDelete(node.id)
        if (deleted) setConfirming(false)
      }

      useEffect(() => {
        if (confirming) {
          confirmingRef.current = true
          const button = confirmRef.current
          if (button) button.focus()
        } else if (confirmingRef.current) {
          confirmingRef.current = false
          const button = deleteRef.current
          if (button) button.focus()
        }
      }, [confirming])

      const fieldBlock = (label, value) => value
        ? h('div', { className: 'kg-field-block' },
          h('div', { className: 'kg-field-name' }, label),
          h('p', { className: 'kg-field-text' }, value))
        : null

      const meta = []
      if (node.confidence) {
        meta.push(
          h('dt', { key: 'confidence-label' }, t('detail.confidence')),
          h('dd', { key: 'confidence-value' }, t(`confidence.${node.confidence}`)))
      }
      if (node.source) {
        meta.push(
          h('dt', { key: 'source-label' }, t('detail.source')),
          h('dd', { key: 'source-value' }, t(`source.${node.source}`)))
      }
      meta.push(
        h('dt', { key: 'created-label' }, t('detail.created')),
        h('dd', { key: 'created-value' }, formatTime(node.createdAt) || node.createdAt),
        h('dt', { key: 'updated-label' }, t('detail.updated')),
        h('dd', { key: 'updated-value' }, formatTime(node.updatedAt) || node.updatedAt),
        h('dt', { key: 'node-id-label' }, t('detail.nodeId')),
        h('dd', { key: 'node-id-value' }, h('code', { className: 'kg-code' }, node.id)),
        h('dt', { key: 'session-label' }, t('detail.session')),
        h('dd', { key: 'session-value', title: node.sessionId ?? undefined },
          node.sessionId ? (sessionName || shortId(node.sessionId)) : t('detail.uiSession')))

      const edgeRows = incident.map(edge => {
        const outgoing = edge.from === node.id
        const otherId = outgoing ? edge.to : edge.from
        const neighbor = byId.get(otherId)
        const rel = t(`rel.${edge.rel}`)
        const badge = neighbor ? h(KindBadge, { kind: neighbor.kind, t }) : null
        const summary = neighbor ? neighbor.summary : otherId
        const description = outgoing
          ? h('span', null,
            h('span', { className: 'kg-link-node' }, t('detail.thisNode')), ' — ',
            h('span', { className: 'kg-link-rel' }, rel), ' → ',
            badge, badge ? ' ' : null, summary)
          : h('span', null,
            badge, badge ? ' ' : null, summary, ' — ',
            h('span', { className: 'kg-link-rel' }, rel), ' → ',
            h('span', { className: 'kg-link-node' }, t('detail.thisNode')))
        return h('div', { key: edge.id, className: 'kg-link-row' },
          h('div', { className: 'kg-link-row-main' }, description),
          h('button', {
            type: 'button', className: 'kg-btn kg-btn-small', disabled: busy,
            onClick: () => onUnlink(edge.id),
            'aria-label': t('action.removeConnection'),
            title: t('action.removeConnection'),
          }, t('action.remove')))
      })

      return h('div', { className: 'kg-panel kg-detail' },
        h('div', { className: 'kg-detail-head' },
          h(KindBadge, { kind: node.kind, t }),
          h('div', { className: 'kg-detail-actions' },
            h('button', {
              type: 'button', className: 'kg-btn kg-btn-small', disabled: busy,
              onClick: onEdit,
            }, t('action.edit')),
            confirming
              ? [
                h('button', {
                  key: 'confirm', ref: confirmRef, type: 'button', className: 'kg-btn kg-btn-small kg-btn-confirm',
                  disabled: busy, onClick: () => void confirmDelete(),
                }, t('action.confirmDelete')),
                h('button', {
                  key: 'cancel', type: 'button', className: 'kg-btn kg-btn-small',
                  disabled: busy, onClick: () => setConfirming(false),
                }, t('action.cancel')),
              ]
              : h('button', {
                key: 'delete', ref: deleteRef, type: 'button', className: 'kg-btn kg-btn-small kg-btn-danger',
                disabled: busy, onClick: () => setConfirming(true),
              }, t('action.delete')))),
        h('h2', { className: 'kg-detail-summary' }, node.summary),
        notice,
        confirming ? h('p', { className: 'kg-warning', role: 'alert' }, t('delete.confirm')) : null,
        fieldBlock(t('form.detail'), node.detail),
        fieldBlock(t('form.evidence'), node.evidence),
        h('dl', { className: 'kg-meta-grid' }, meta),
        h('div', { className: 'kg-section' },
          h('h3', { className: 'kg-section-title' }, t('detail.tags')),
          tags.length > 0
            ? h('div', { className: 'kg-tag-list' }, tags.map(tag => h('span', { key: tag, className: 'kg-tag' }, tag)))
            : h('div', { className: 'kg-muted' }, t('detail.noTags'))),
        h('div', { className: 'kg-section' },
          h('h3', { className: 'kg-section-title' }, t('detail.connections')),
          edgeRows.length > 0
            ? h('div', null, edgeRows)
            : h('div', { className: 'kg-muted' }, t('detail.noConnections'))),
        h('div', { className: 'kg-section' },
          h('h3', { className: 'kg-section-title' }, t('detail.addConnection')),
          others.length === 0
            ? h('div', { className: 'kg-muted' }, t('detail.noOtherNodes'))
            : h('div', { className: 'kg-link-form' },
              h('label', { className: 'kg-form-row' },
                h('span', { className: 'kg-label' }, t('edge.rel')),
                h('select', {
                  className: 'kg-select', value: relation, disabled: busy,
                  onChange: event => {
                    setRelation(event.target.value)
                    setConnectionNotice('')
                  },
                }, RELATIONS.map(item => h('option', { key: item, value: item }, t(`rel.${item}`)))),
                h('span', { className: 'kg-hint' }, t(`hint.rel.${relation}`))),
              h('label', { className: 'kg-form-row' },
                h('span', { className: 'kg-label' }, t('edge.to')),
                h('select', {
                  className: 'kg-select', value: target, disabled: busy,
                  onChange: event => {
                    setTarget(event.target.value)
                    setConnectionNotice('')
                  },
                },
                  h('option', { value: '' }, t('edge.chooseTarget')),
                  others.map(candidate => h('option', { key: candidate.id, value: candidate.id },
                    `[${t(`kind.${candidate.kind}`)}] ${truncate(candidate.summary, 60)}`)))),
              connectionNotice ? h('div', { className: 'kg-warning', role: 'alert' }, connectionNotice) : null,
              h('button', {
                type: 'button', className: 'kg-btn kg-btn-primary',
                disabled: busy || !target, onClick: () => void connect(),
              }, t('action.addConnection')))))
    }

    /** Create/edit form for one node. */
    function NodeForm({ mode, initial, t, busy, error, conflict, onSubmit, onCancel, onDirty, onLoadLatest }) {
      const [kind, setKind] = useState(initial.kind || 'fact')
      const [summary, setSummary] = useState(initial.summary || '')
      const [detail, setDetail] = useState(initial.detail || '')
      const [evidence, setEvidence] = useState(initial.evidence || '')
      const [confidence, setConfidence] = useState(initial.confidence || '')
      const [source, setSource] = useState(initial.source || (mode === 'create' ? 'inference' : ''))
      const [tags, setTags] = useState(Array.isArray(initial.tags) ? initial.tags.join(', ') : '')
      const summaryRef = useRef(null)
      const initialSignature = useRef(null)

      useEffect(() => {
        const field = summaryRef.current
        if (field) field.focus()
      }, [])

      // Report whether the draft differs from what was loaded so the page can
      // warn instead of silently discarding typed text.
      const signature = [kind, summary, detail, evidence, confidence, source, tags].join('\u0000')
      if (initialSignature.current === null) {
        initialSignature.current = [initial.kind || 'fact', initial.summary || '', initial.detail || '',
          initial.evidence || '', initial.confidence || '',
          initial.source || (mode === 'create' ? 'inference' : ''),
          Array.isArray(initial.tags) ? initial.tags.join(', ') : ''].join('\u0000')
      }
      const dirty = signature !== initialSignature.current
      useEffect(() => {
        if (typeof onDirty === 'function') onDirty(dirty)
      }, [dirty, onDirty])

      const submit = event => {
        event.preventDefault()
        if (busy || summary.trim() === '') return
        void onSubmit({
          kind,
          summary,
          detail,
          evidence,
          confidence,
          source,
          tags: tags.split(',').map(item => item.trim()).filter(item => item !== ''),
        })
      }

      return h('form', { className: 'kg-panel kg-form', onSubmit: submit },
        h('h2', { className: 'kg-form-title' }, t(mode === 'create' ? 'form.createTitle' : 'form.editTitle')),
        error ? h('div', { className: 'kg-error', role: 'alert' }, error) : null,
        h('label', { className: 'kg-form-row' },
          h('span', { className: 'kg-label' }, t('form.kind')),
          h('select', {
            className: 'kg-select', value: kind, disabled: busy,
            onChange: event => setKind(event.target.value),
          }, KINDS.map(item => h('option', { key: item, value: item }, t(`kind.${item}`)))),
          h('span', { className: 'kg-hint' }, t(`hint.kind.${kind}`))),
        h('label', { className: 'kg-form-row' },
          h('span', { className: 'kg-label' }, t('form.summary')),
          h('textarea', {
            ref: summaryRef, className: 'kg-textarea', rows: 2, value: summary, disabled: busy, required: true,
            onChange: event => setSummary(event.target.value),
          })),
        h('label', { className: 'kg-form-row' },
          h('span', { className: 'kg-label' }, t('form.detail')),
          h('textarea', {
            className: 'kg-textarea', rows: 5, value: detail, disabled: busy,
            onChange: event => setDetail(event.target.value),
          })),
        h('label', { className: 'kg-form-row' },
          h('span', { className: 'kg-label' }, t('form.evidence')),
          h('textarea', {
            className: 'kg-textarea', rows: 3, value: evidence, disabled: busy,
            onChange: event => setEvidence(event.target.value),
          })),
        h('label', { className: 'kg-form-row' },
          h('span', { className: 'kg-label' }, t('form.confidence')),
          h('select', {
            className: 'kg-select', value: confidence, disabled: busy,
            onChange: event => setConfidence(event.target.value),
          },
            h('option', { value: '' }, t('form.unset')),
            CONFIDENCES.map(item => h('option', { key: item, value: item }, t(`confidence.${item}`))))),
        h('label', { className: 'kg-form-row' },
          h('span', { className: 'kg-label' }, t('form.source')),
          h('select', {
            className: 'kg-select', value: source, disabled: busy,
            onChange: event => setSource(event.target.value),
          },
            h('option', { value: '' }, t('form.unset')),
            SOURCES.map(item => h('option', { key: item, value: item }, t(`source.${item}`))))),
        h('label', { className: 'kg-form-row' },
          h('span', { className: 'kg-label' }, t('form.tags')),
          h('input', {
            type: 'text', className: 'kg-input', value: tags, disabled: busy,
            onChange: event => setTags(event.target.value),
          }),
          h('span', { className: 'kg-label kg-tags-hint' }, t('form.tagsHint'))),
        h('div', { className: 'kg-form-actions' },
          conflict
            ? h('button', {
              type: 'button', className: 'kg-btn', disabled: busy, onClick: onLoadLatest,
            }, t('action.loadLatest'))
            : null,
          h('button', {
            type: 'button', className: 'kg-btn', disabled: busy, onClick: onCancel,
          }, t('action.cancel')),
          h('button', {
            type: 'submit', className: 'kg-btn kg-btn-primary',
            disabled: busy || summary.trim() === '',
          }, busy ? t('form.saving') : t('action.save'))))
    }

    /** The main-column page. */
    function KnowledgePanel({ t, useSessions }) {
      const [workspaces, setWorkspaces] = useState([])
      const [workspaceId, setWorkspaceId] = useState('')
      const [graph, setGraph] = useState(EMPTY_GRAPH)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [loadError, setLoadError] = useState('')
      const [actionError, setActionError] = useState('')
      const [stale, setStale] = useState(false)
      const [graphLoaded, setGraphLoaded] = useState(false)
      const [query, setQuery] = useState('')
      const [kindFilter, setKindFilter] = useState('')
      const [tagFilter, setTagFilter] = useState('')
      const [sessionFilter, setSessionFilter] = useState('')
      const [view, setView] = useState('list')
      const [selectedId, setSelectedId] = useState(null)
      const [editor, setEditor] = useState(null)
      const [editorDirty, setEditorDirty] = useState(false)
      const [editorError, setEditorError] = useState('')
      const [editorConflict, setEditorConflict] = useState(false)
      const mounted = useRef(true)
      const asideRef = useRef(null)
      const hadEditor = useRef(false)
      const hadSelection = useRef(false)
      const sessionList = useSessions(snapshot => snapshot)

      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])

      // Bootstrap: workspaces plus the remembered or first selection.
      useEffect(() => {
        let cancelled = false
        void (async () => {
          try {
            const data = await fetchState('')
            if (cancelled) return
            const list = Array.isArray(data.workspaces) ? data.workspaces : []
            setWorkspaces(list)
            const stored = window.localStorage.getItem(STORAGE_KEY)
            const next = pickWorkspace(list, stored)
            setWorkspaceId(next)
            setLoadError('')
            if (next === '') {
              setLoading(false)
              setGraphLoaded(false)
            }
          } catch (caught) {
            if (!cancelled) {
              setLoadError(errorMessage(caught, t('error.load')))
              setLoading(false)
              setGraphLoaded(false)
            }
          }
        })()
        return () => { cancelled = true }
        // t is intentionally not a dependency: a locale change must not re-bootstrap.
      }, [])

      // Load the selected workspace's graph, and refresh it on focus and while visible.
      useEffect(() => {
        if (!workspaceId) return undefined
        let cancelled = false
        let loadedOnce = false
        setLoading(true)
        setGraph(EMPTY_GRAPH)
        setGraphLoaded(false)
        setStale(false)
        setLoadError('')
        const load = async silent => {
          try {
            const data = await fetchState(workspaceId)
            if (cancelled) return
            setWorkspaces(Array.isArray(data.workspaces) ? data.workspaces : [])
            setGraph(asGraph(data.graph))
            setGraphLoaded(true)
            setLoadError('')
            setStale(false)
            loadedOnce = true
          } catch (caught) {
            if (cancelled) return
            if (caught && caught.code === 'workspace-not-found') {
              // The registry dropped this workspace; fall back to a live one
              // instead of retrying a target that can never answer again.
              await recoverWorkspaces()
              return
            }
            if (silent) {
              if (loadedOnce) setStale(true)
            } else {
              setLoadError(errorMessage(caught, t('error.load')))
              setGraphLoaded(false)
            }
          } finally {
            if (!cancelled && !silent) setLoading(false)
          }
        }
        void load(false)
        window.localStorage.setItem(STORAGE_KEY, workspaceId)
        const timer = window.setInterval(() => {
          if (document.visibilityState === 'visible') void load(true)
        }, 4000)
        const onFocus = () => { void load(true) }
        window.addEventListener('focus', onFocus)
        return () => {
          cancelled = true
          window.clearInterval(timer)
          window.removeEventListener('focus', onFocus)
        }
        // t intentionally stays out of this effect for the same reason.
      }, [workspaceId])

      const nodes = Array.isArray(graph.nodes) ? graph.nodes : []
      const edges = Array.isArray(graph.edges) ? graph.edges : []
      const sessionsById = sessionList && sessionList.byId ? sessionList.byId : {}
      const sessionTitle = id => {
        const summary = typeof id === 'string' ? sessionsById[id] : undefined
        return summary && typeof summary.displayTitle === 'string' ? summary.displayTitle : ''
      }
      // A plain label for the details pane, which already prints the "Session" caption.
      const sessionDisplayName = id => (typeof id === 'string' && id !== '' ? sessionTitle(id) || shortId(id) : '')
      // The filter option is standalone, so it keeps the localized "Session {id}" form.
      const sessionOptionLabel = id => sessionTitle(id) || t('filter.sessionOption', { id: shortId(id) })

      const tags = useMemo(() => {
        // The Host matches tags case-insensitively, so collapse "API" and "api"
        // into one option and keep the first spelling seen.
        const values = new Map()
        for (const node of nodes) {
          for (const tag of Array.isArray(node.tags) ? node.tags : []) {
            const key = tag.toLowerCase()
            if (!values.has(key)) values.set(key, tag)
          }
        }
        return [...values.values()].sort((left, right) => left.localeCompare(right))
      }, [nodes])

      const sessions = useMemo(() => {
        const values = new Set()
        for (const node of nodes) values.add(node.sessionId ?? UI_SESSION)
        return [...values].sort((left, right) => {
          if (left === UI_SESSION) return -1
          if (right === UI_SESSION) return 1
          return left.localeCompare(right)
        })
      }, [nodes])

      // Drop a filter whose option vanished after a refresh or deletion.
      useEffect(() => {
        const tagStillOffered = tags.some(tag => tag.toLowerCase() === tagFilter.toLowerCase())
        if (tagFilter !== '' && !tagStillOffered) setTagFilter('')
        if (sessionFilter !== '' && !sessions.includes(sessionFilter)) setSessionFilter('')
        if (kindFilter !== '' && !KINDS.includes(kindFilter)) setKindFilter('')
      }, [tags, sessions, tagFilter, sessionFilter, kindFilter])

      const visibleNodes = useMemo(() => {
        const tokens = query.trim().toLowerCase().split(/\s+/).filter(token => token !== '')
        const matching = nodes.filter(node => {
          if (kindFilter !== '' && node.kind !== kindFilter) return false
          if (tagFilter !== '' && !(Array.isArray(node.tags)
            && node.tags.some(tag => tag.toLowerCase() === tagFilter.toLowerCase()))) return false
          if (sessionFilter !== '' && (node.sessionId ?? UI_SESSION) !== sessionFilter) return false
          if (tokens.length > 0) {
            const haystack = [
              node.summary,
              node.detail ?? '',
              node.evidence ?? '',
              ...(Array.isArray(node.tags) ? node.tags : []),
            ].join('\n').toLowerCase()
            if (!tokens.every(token => haystack.includes(token))) return false
          }
          return true
        })
        return matching.sort((left, right) => {
          if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? 1 : -1
          return left.id < right.id ? 1 : left.id > right.id ? -1 : 0
        })
      }, [nodes, kindFilter, tagFilter, sessionFilter, query])

      const visibleEdges = useMemo(() => {
        const ids = new Set(visibleNodes.map(node => node.id))
        return edges.filter(edge => ids.has(edge.from) && ids.has(edge.to))
      }, [edges, visibleNodes])

      const selectedNode = selectedId === null ? null : nodes.find(node => node.id === selectedId) ?? null
      const filtersActive = query.trim() !== '' || kindFilter !== '' || tagFilter !== '' || sessionFilter !== ''
      // A filter can hide the node whose details are open. Keep the selection but
      // say so, instead of showing a pane that no longer matches the list.
      const selectionHidden = selectedNode !== null && filtersActive
        && !visibleNodes.some(node => node.id === selectedNode.id)

      // Move focus to the details/form so a keyboard user is not stranded in the
      // list after selecting a node, opening an editor, or finishing an edit.
      useEffect(() => {
        if (editor) {
          hadEditor.current = true
          return
        }
        const closedEditor = hadEditor.current
        if (closedEditor) hadEditor.current = false
        let shouldFocus = false
        if (selectedId !== null) {
          hadSelection.current = true
          shouldFocus = true
        } else if (hadSelection.current) {
          hadSelection.current = false
          shouldFocus = true
        }
        if (!shouldFocus && !closedEditor) return
        const aside = asideRef.current
        if (!aside) return
        if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1480px)').matches) {
          aside.scrollIntoView({ block: 'nearest' })
        }
        aside.focus({ preventScroll: true })
      }, [selectedId, editor])

      const clearFilters = () => {
        setQuery('')
        setKindFilter('')
        setTagFilter('')
        setSessionFilter('')
      }

      const adopt = data => {
        setWorkspaces(Array.isArray(data.workspaces) ? data.workspaces : [])
        setGraph(asGraph(data.graph))
      }

      /**
       * Recover when the selected workspace disappeared from the registry: drop
       * it, fall back to a surviving workspace, and never leave the page stuck
       * retrying a workspace that will never answer again.
       */
      const recoverWorkspaces = async () => {
        try {
          const data = await fetchState('')
          if (!mounted.current) return
          const list = Array.isArray(data.workspaces) ? data.workspaces : []
          setWorkspaces(list)
          setSelectedId(null)
          setEditor(null)
          setStale(false)
          setLoadError('')
          const next = pickWorkspace(list, workspaceId)
          if (next === '') {
            setWorkspaceId('')
            setGraph(EMPTY_GRAPH)
            setGraphLoaded(false)
            setLoading(false)
            window.localStorage.removeItem(STORAGE_KEY)
            return
          }
          setWorkspaceId(next)
        } catch (caught) {
          if (!mounted.current) return
          setLoadError(errorMessage(caught, t('error.load')))
          setGraphLoaded(false)
          setLoading(false)
        }
      }

      const reload = async () => {
        setActionError('')
        if (workspaceId) {
          setStale(false)
          try {
            const data = await fetchState(workspaceId)
            if (!mounted.current) return
            adopt(data)
            setGraphLoaded(true)
            setLoadError('')
          } catch (caught) {
            if (!mounted.current) return
            if (caught && caught.code === 'workspace-not-found') {
              await recoverWorkspaces()
              return
            }
            setLoadError(errorMessage(caught, t('error.load')))
            setGraphLoaded(false)
            setStale(false)
          }
          return
        }
        setLoading(true)
        setLoadError('')
        try {
          const data = await fetchState('')
          if (!mounted.current) return
          const list = Array.isArray(data.workspaces) ? data.workspaces : []
          setWorkspaces(list)
          const next = pickWorkspace(list, window.localStorage.getItem(STORAGE_KEY))
          setWorkspaceId(next)
          if (next === '') {
            setLoading(false)
            setGraphLoaded(false)
          }
        } catch (caught) {
          if (mounted.current) {
            setLoadError(errorMessage(caught, t('error.load')))
            setLoading(false)
            setGraphLoaded(false)
          }
        }
      }

      /** Run one mutation; failures inside the editor stay next to the form. */
      const operate = async (body, { fromForm = false } = {}) => {
        if (!workspaceId || !graphLoaded) return null
        setBusy(true)
        setActionError('')
        if (fromForm) {
          setEditorError('')
          setEditorConflict(false)
        }
        try {
          const result = await postOperation(workspaceId, body)
          try {
            adopt(await fetchState(workspaceId))
            setGraphLoaded(true)
            setLoadError('')
            setStale(false)
          } catch {
            setStale(true)
          }
          return result
        } catch (caught) {
          const message = errorMessage(caught, t('error.save'))
          if (fromForm) {
            setEditorError(message)
            setEditorConflict(caught && caught.code === 'edit-conflict')
          } else {
            setActionError(message)
          }
          return null
        } finally {
          setBusy(false)
        }
      }

      const changeWorkspace = event => {
        const next = event.target.value
        if (editor && editorDirty && typeof window.confirm === 'function'
          && !window.confirm(t('editor.discard'))) return
        setWorkspaceId(next)
        setSelectedId(null)
        setEditor(null)
        setEditorError('')
        setEditorConflict(false)
        setEditorDirty(false)
        setQuery('')
        setKindFilter('')
        setTagFilter('')
        setSessionFilter('')
        setActionError('')
        setLoadError('')
        setStale(false)
        setGraphLoaded(false)
        setGraph(EMPTY_GRAPH)
        if (next === '') {
          setLoading(false)
        } else {
          setLoading(true)
        }
      }

      const selectNode = id => {
        if (editor && editorDirty && typeof window.confirm === 'function'
          && !window.confirm(t('editor.discard'))) return
        setSelectedId(id)
        setEditor(null)
        setEditorError('')
        setEditorConflict(false)
        setEditorDirty(false)
      }

      const startCreate = () => {
        setEditor({
          mode: 'create',
          initial: { kind: 'fact', summary: '', detail: '', evidence: '', confidence: '', source: 'inference', tags: [] },
        })
      }

      const startEdit = () => {
        if (!selectedNode) return
        setEditor({
          mode: 'edit',
          id: selectedNode.id,
          initial: {
            kind: selectedNode.kind,
            summary: selectedNode.summary,
            detail: selectedNode.detail ?? '',
            evidence: selectedNode.evidence ?? '',
            confidence: selectedNode.confidence ?? '',
            source: selectedNode.source ?? '',
            tags: Array.isArray(selectedNode.tags) ? selectedNode.tags : [],
            updatedAt: selectedNode.updatedAt,
          },
        })
      }

      /**
       * Replace a conflicting edit with the Host's current value so the operator
       * can review the newer text before saving again.
       */
      const loadLatest = () => {
        if (!editor || editor.mode !== 'edit') return
        const current = nodes.find(node => node.id === editor.id)
        setEditorError('')
        setEditorConflict(false)
        if (!current) {
          setEditor(null)
          setSelectedId(null)
          return
        }
        setEditor({
          mode: 'edit',
          id: current.id,
          initial: {
            kind: current.kind,
            summary: current.summary,
            detail: current.detail ?? '',
            evidence: current.evidence ?? '',
            confidence: current.confidence ?? '',
            source: current.source ?? '',
            tags: Array.isArray(current.tags) ? current.tags : [],
            updatedAt: current.updatedAt,
          },
        })
      }

      const saveNode = async fields => {
        if (!editor) return
        if (editor.mode === 'create') {
          const result = await operate({ action: 'record', nodes: [fields] }, { fromForm: true })
          if (result && Array.isArray(result.nodes) && result.nodes[0]) {
            setSelectedId(result.nodes[0].id)
            setEditor(null)
            setEditorDirty(false)
          }
          return
        }
        const result = await operate({
          action: 'update',
          id: editor.id,
          patch: fields,
          expectedUpdatedAt: editor.initial.updatedAt,
        }, { fromForm: true })
        if (result) {
          setEditor(null)
          setEditorDirty(false)
        }
      }

      const deleteNode = async id => {
        const result = await operate({ action: 'delete', nodeIds: [id] })
        if (result) {
          setSelectedId(null)
          setEditor(null)
        }
        return result !== null
      }

      const linkNodes = async (from, rel, to) => {
        return operate({ action: 'link', from, rel, to })
      }

      const unlinkEdge = async edgeId => {
        await operate({ action: 'unlink', edgeId })
      }

      const countText = t('count.summary', { nodes: nodes.length, links: edges.length })
      const filteredText = filtersActive
        ? ` · ${t('count.filtered', { shown: visibleNodes.length, total: nodes.length })}`
        : ''

      const retryButton = h('button', {
        type: 'button', className: 'kg-btn kg-btn-primary',
        disabled: busy || loading, onClick: () => void reload(),
      }, t('action.retry'))
      const loadErrorDetail = loadError && loadError !== t('error.load') ? loadError : ''
      const loadErrorHint = h('div', null,
        loadErrorDetail ? h('div', null, loadErrorDetail) : null,
        h('div', { className: 'kg-muted' }, t('error.loadHint')))

      let mainContent
      if (loading) {
        mainContent = h('div', { className: 'kg-empty' }, t('loading'))
      } else if (loadError) {
        mainContent = h(EmptyState, { title: t('error.load'), hint: loadErrorHint, action: retryButton })
      } else if (!workspaceId) {
        mainContent = h(EmptyState, { title: t('workspace.emptyTitle'), hint: t('workspace.emptyHint') })
      } else if (!graphLoaded) {
        mainContent = h(EmptyState, { title: t('error.load'), hint: t('error.loadHint'), action: retryButton })
      } else {
        let middle
        if (visibleNodes.length === 0) {
          middle = h(EmptyState, {
            title: nodes.length === 0 ? t('list.emptyNone') : t('list.empty'),
            hint: nodes.length === 0 ? t('list.emptyHint') : null,
            action: nodes.length > 0
              ? h('button', { type: 'button', className: 'kg-btn kg-btn-small', onClick: clearFilters }, t('action.clearFilters'))
              : null,
          })
        } else if (view === 'graph') {
          middle = h(GraphView, {
            nodes: visibleNodes, edges: visibleEdges, selectedId, onSelect: selectNode, t,
          })
        } else {
          middle = h(NodeList, {
            nodes: visibleNodes, edges, selectedId, onSelect: selectNode, t,
          })
        }

        let aside
        if (editor) {
          aside = h(NodeForm, {
            // Remount when the loaded baseline changes so "load latest" clears
            // the stale draft instead of leaving edited fields in place.
            key: editor.mode === 'create' ? 'create' : `edit:${editor.id}:${editor.initial.updatedAt}`,
            mode: editor.mode, initial: editor.initial, t, busy,
            error: editorError, conflict: editorConflict,
            onSubmit: saveNode,
            onCancel: () => {
              setEditor(null)
              setEditorError('')
              setEditorConflict(false)
              setEditorDirty(false)
            },
            onDirty: setEditorDirty,
            onLoadLatest: loadLatest,
          })
        } else if (selectedNode) {
          const hiddenNotice = selectionHidden
            ? h('div', { className: 'kg-notice', role: 'status' }, t('selection.hidden'))
            : null
          aside = h(NodeDetail, {
            key: `detail:${selectedNode.id}`,
            node: selectedNode, nodes, edges, t, busy,
            sessionName: selectedNode.sessionId ? sessionDisplayName(selectedNode.sessionId) : '',
            onEdit: startEdit, onDelete: deleteNode, onLink: linkNodes, onUnlink: unlinkEdge,
            notice: hiddenNotice,
          })
        } else {
          aside = h('div', { className: 'kg-panel kg-detail-empty' },
            h('div', { className: 'kg-empty-title' }, t('detail.empty')),
            h('div', null, t('detail.emptyHint')))
        }

        mainContent = h('div', { className: 'kg-content' },
          h('section', { className: 'kg-main' }, middle),
          h('aside', {
            ref: asideRef,
            className: 'kg-aside',
            role: 'region',
            'aria-label': t('detail.pane'),
            tabIndex: -1,
          }, aside))
      }

      return h('div', { className: 'kg-root' },
        h('style', null, STYLES),
        h('div', { className: 'kg-shell' },
          h('header', { className: 'kg-header' },
            h('div', null,
              h('h1', { className: 'kg-title' }, t('title')),
              h('p', { className: 'kg-subtitle' }, t('subtitle')),
              !loading && graphLoaded && workspaceId
                ? h('p', { className: 'kg-count' }, countText + filteredText)
                : null),
            h('div', { className: 'kg-head-right' },
              h('label', { className: 'kg-field-inline' },
                h('span', { className: 'kg-label' }, t('workspace.label')),
                h('select', {
                  className: 'kg-select kg-workspace',
                  value: workspaceId,
                  disabled: busy || loading || workspaces.length === 0,
                  'aria-label': t('workspace.label'),
                  onChange: changeWorkspace,
                },
                  workspaces.length === 0
                    ? h('option', { value: '' }, t('workspace.placeholder'))
                    : workspaces.map(workspace => h('option', { key: workspace.id, value: workspace.id },
                      `${workspace.title} — ${workspace.path}`)))),
              h('button', {
                type: 'button', className: 'kg-btn', disabled: loading || busy,
                onClick: () => void reload(),
              }, t('action.refresh')))),

          actionError ? h('div', { className: 'kg-error', role: 'alert' }, actionError) : null,
          stale ? h('div', { className: 'kg-notice', role: 'status' }, t('error.stale')) : null,

          workspaceId && graphLoaded && !loading
            ? h('div', { className: 'kg-toolbar' },
              h('div', { className: 'kg-segmented', role: 'group', 'aria-label': t('view.label') },
                h('button', {
                  type: 'button', className: 'kg-seg', 'aria-pressed': view === 'list',
                  onClick: () => setView('list'),
                }, t('view.list')),
                h('button', {
                  type: 'button', className: 'kg-seg', 'aria-pressed': view === 'graph',
                  onClick: () => setView('graph'),
                }, t('view.graph'))),
              h('input', {
                type: 'search', className: 'kg-input kg-search', value: query,
                'aria-label': t('search.placeholder'), placeholder: t('search.placeholder'),
                onChange: event => setQuery(event.target.value),
              }),
              h('select', {
                className: 'kg-select kg-filter', value: kindFilter,
                'aria-label': t('filter.kind'), title: t('filter.kind'),
                onChange: event => setKindFilter(event.target.value),
              },
                h('option', { value: '' }, t('filter.allKinds')),
                KINDS.map(kind => h('option', { key: kind, value: kind }, t(`kind.${kind}`)))),
              h('select', {
                className: 'kg-select kg-filter', value: tagFilter,
                'aria-label': t('filter.tag'), title: t('filter.tag'),
                onChange: event => setTagFilter(event.target.value),
              },
                h('option', { value: '' }, t('filter.allTags')),
                tags.map(tag => h('option', { key: tag, value: tag }, tag))),
              h('select', {
                className: 'kg-select kg-filter', value: sessionFilter,
                'aria-label': t('filter.session'), title: t('filter.session'),
                onChange: event => setSessionFilter(event.target.value),
              },
                h('option', { value: '' }, t('filter.allSessions')),
                sessions.map(session => h('option', { key: session, value: session },
                  session === UI_SESSION
                    ? t('filter.uiSession')
                    : sessionOptionLabel(session)))),
              filtersActive
                ? h('button', {
                  type: 'button', className: 'kg-btn kg-btn-small', onClick: clearFilters,
                }, t('action.clearFilters'))
                : null,
              h('button', {
                type: 'button', className: 'kg-btn kg-btn-primary',
                disabled: busy, onClick: startCreate,
              }, t('action.addNode')))
            : null,

          mainContent))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, 'en', DICTIONARY), 'knowledge-graph: locale')
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          label: () => t('nav.label'),
        }, KnowledgeIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, KnowledgePanel))
      },
    }
  },
})
