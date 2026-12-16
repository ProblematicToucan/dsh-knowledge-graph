/** Errors shared by the knowledge-graph Host modules. */

/** A user-facing failure whose status, code, and message travel to the caller. */
export class KnowledgeError extends Error {
  /**
   * @param status - HTTP status for an answered request.
   * @param code - stable machine code.
   * @param message - user-facing reason.
   */
  constructor(status, code, message) {
    super(message)
    this.name = 'KnowledgeError'
    this.status = status
    this.code = code
  }
}

/** Thrown for malformed caller input. */
export function invalid(message) {
  return new KnowledgeError(400, 'invalid-input', message)
}

/** Thrown for a missing node, edge, or workspace. */
export function notFound(message) {
  return new KnowledgeError(404, 'not-found', message)
}
