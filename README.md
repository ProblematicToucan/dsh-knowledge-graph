# Knowledge graph

[![powered by dsh](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![DSH version](https://img.shields.io/badge/DSH-%5E0.3.0--rc.2-4D6BFE?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness)
[![Node.js](https://img.shields.io/badge/Node.js-24-5FA04E?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)

Adds a **Knowledge** entry to the left sidebar and a per-workspace exploration graph that agents can read and write with tools.

## Requirements and install

- DeepSeek Harness `0.3.0-rc.2` or a compatible `0.3.x` release (declared by `engines.dsh`).
- Node.js 24 for running the test suite.

Clone this repository, then add the checkout as a local bundle in DSH: open **Plugins**, choose **Add plugin**, and select the cloned folder (or ask the DSH agent to install the bundle from that folder). Enable the **Knowledge graph** plugin row if it is not enabled. The **Knowledge** entry then appears in the sidebar.

The page has two views:

- **List** — newest first, with search, kind, tag, and session filters.
- **Graph** — an SVG node-link view colored by node kind; selecting a node opens its fields and connections in the side pane.

Both views support editing: add, update, and delete nodes, and add or remove directed connections. Delete is permanent; deleting a node also deletes every connection touching it.

## Data model

Each registered workspace has one shared graph. Every session in that workspace reads and writes the same nodes, and each node keeps the `sessionId` of its creator (or `null` when created in the sidebar).

Node kinds:

- `goal` — an objective
- `intent` — a direction to explore
- `fact` — an observation or conclusion
- `finding` — a confirmed result
- `hint` — a lead

Node fields: `summary` (required), `detail`, `evidence`, `confidence` (`observed` or `inferred`), `source` (`target_response`, `tool_output`, `third_party_intel`, `operator_input`, or `inference`), `tags`, `sessionId`, `createdAt`, and `updatedAt`.

Connections are directed edges with ARTEX’s relation names: `spawns`, `derived_from`, `yields`, and `proves`. The UI does not enforce node-kind pairs for a relation; it only requires both endpoints to exist, the relation to be one of those four, and the endpoints to differ.

## Agent tools

- `knowledge_record` — add one or more nodes, optionally with outgoing links to existing nodes.
- `knowledge_search` — newest-first compact results with query, kind, tag, session, limit, and offset.
- `knowledge_get` — one node’s full fields, incident edges, and neighbor summaries.
- `knowledge_update` — change a node’s fields; empty strings or `null` clear optional text, confidence, or source, and tags replace the whole tag list. Passing `expectedUpdatedAt` from the latest `knowledge_get` makes the update fail with a conflict message if the node changed meanwhile.
- `knowledge_link` — add or remove a directed edge between two nodes.
- `knowledge_delete` — permanently delete nodes and/or edges; deleting a node removes its incident edges.

Tools resolve the workspace from the calling session: first through the workspace’s session list, then by the session working directory for subagent or freshly created sessions. A session not attached to a registered workspace gets a clear tool error.

## Storage

Graphs are stored as JSON in the DSH home, one file per workspace:

```
$DSH_HOME/plugin-data/knowledge-graph/workspaces/<workspaceId>.json
```

Reads and writes for a workspace are serialized, and each write uses an atomic rename. The data is plugin-owned and is not derived from session logs, so it survives restart, resume, and fork. Removing a workspace leaves its file in this directory; it is not read again unless a workspace with the same id is registered.

## Behavior and limits

- The sidebar page refreshes the open workspace on focus and every four seconds while the page is visible, so agent writes appear without a manual refresh.
- A failed background refresh shows a stale-data notice and keeps the loaded graph. A failed initial load or manual refresh shows a retry state and hides editing controls until a load succeeds; action errors stay visible until the next action or manual refresh.
- An edit form sends the node’s `updatedAt` with its save. If an agent or another window changes the node while the form is open, the Host rejects the stale save with a conflict message instead of overwriting the newer fields.
- The page remembers the last selected workspace. Session filter options use the Client’s session display title when the session is known there, and fall back to a shortened id otherwise.
- If a registered workspace disappears while the page is open, the next refresh detects the `workspace-not-found` answer and falls back to a surviving workspace, or to the empty state when none remain; the page does not retry a workspace that can never answer again.
- An open editor keeps its draft. Switching workspace or selecting another node while the form has unsaved changes asks for confirmation first.
- Tag filtering matches the Host: `API` and `api` are one filter option, and the comparison is case-insensitive.
- A save rejected by a conflict keeps the typed values, shows the error beside the form, and offers **Load latest** to reload the newer values before retrying.
- The graph keeps a minimum drawing width and scrolls horizontally on narrow panes; below 1480 px the detail pane moves under the list. Selecting a node, opening an editor, or finishing an edit moves keyboard focus to the detail/form area.
- The plugin does not inject facts into prompts, extract facts from conversations, embed the ARTEX taxonomy pack, or run ARTEX’s planner/worker loop.
- Both the page and the tools call the same Host operations. Browser changes use `GET /knowledge-graph/state` and `POST /knowledge-graph/op`. These named routes rely on the WebServer’s default required-auth admission, which rejects an unauthenticated request with `401` before the handler runs; the plugin does not re-implement authentication.
- The Client UI is English only; the Host sends no localized strings.

## Implementation notes

Host half, split by responsibility:

- `index.js` — composition only; declares `inject` and wires the store to the tools and routes.
- `lib/schema.js` — domain vocabulary (`KINDS`, `RELATIONS`, `CONFIDENCES`, `SOURCES`), route paths, and input limits.
- `lib/errors.js` — `KnowledgeError` plus the `invalid` and `notFound` builders.
- `lib/input.js` — pure argument parsing and validation.
- `lib/graph.js` — pure graph operations over an in-memory graph value.
- `lib/store.js` — per-workspace JSON files, serialized mutations, atomic writes.
- `lib/workspaces.js` — workspace lookup and tool-session workspace resolution.
- `lib/tools.js` — the six model-facing tools.
- `lib/routes.js` — the two browser routes.

Client half:

- `client.js` (slots `sidebar.panellist` id `knowledge-graph` and `main` key `knowledge-graph`, locale namespace `knowledge-graph`).
- The browser module uses only React from the module table; no Harness Client package is imported and no external library is required.
- Styling uses the `--dsw-alias-*` theme tokens and the sidebar’s existing layout; component-local styles are rendered inside the panel and disappear with it.

## Tests

```bash
cd plugins/knowledge-graph
node --test
```

The suite covers the pure graph operations and validation, the JSON store (including serialized concurrent mutations, a failed mutation leaving the file untouched, and corrupt data), the Host composition and all six tools against a fake ctx without a `connection` service, the browser routes, and the browser bundle’s slot and locale registrations. Browser rendering, keyboard behavior, and the live Host round trip are verified manually.
