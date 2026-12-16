/**
 * Domain vocabulary and limits shared by the Host modules.
 * The browser bundle in client.js mirrors these values; keep them in sync.
 */

export const KINDS = ['goal', 'intent', 'fact', 'finding', 'hint']
export const RELATIONS = ['spawns', 'derived_from', 'yields', 'proves']
export const CONFIDENCES = ['observed', 'inferred']
export const SOURCES = ['target_response', 'tool_output', 'third_party_intel', 'operator_input', 'inference']

export const ROUTE_STATE = '/knowledge-graph/state'
export const ROUTE_OPERATION = '/knowledge-graph/op'
export const MAX_BODY_BYTES = 1024 * 1024
export const MAX_NODES_PER_RECORD = 50
export const MAX_SUMMARY = 4000
export const MAX_DETAIL = 20000
export const MAX_EVIDENCE = 4000
export const MAX_TAGS = 50
export const MAX_TAG = 64
export const DEFAULT_SEARCH_LIMIT = 20
export const MAX_SEARCH_LIMIT = 100
