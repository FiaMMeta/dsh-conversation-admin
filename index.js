/**
 * Conversation admin Host half: move a conversation into another workspace,
 * permanently delete conversations, and keep a reusable archive of a deleted
 * conversation so it can be imported again later.
 *
 * 对话管理（宿主半边）：把对话移动到其他工作区、永久删除对话，并在删除前把对话存成
 * 可复用的存档，以便日后重新导入。
 *
 * DSH itself only archives sessions, and workspace membership comes from the
 * `cwd` recorded in the session log header. The workspace registry validates
 * that cwd against headers it indexed at startup, so a log rewritten in place
 * would be rejected until the app restarts; a move therefore copies the stored
 * event log into a new session whose header names the target directory, and
 * then drops the source session.
 *
 * Other plugins and views may hold a live session open, so nothing here takes
 * write ownership of a stored log: reads use a read handle, copies are written
 * through `sessionPersistence.create`, the live store entry is detached through
 * the session service, and the source is removed by deleting its stored
 * directory, which the backend tolerates while a live handle exists.
 *
 * A stored copy must also repair the events that carry the session's own
 * identity — `session-log-deepseek/delivery-accepted` — because DSH refuses a
 * current-generation log whose delivery marker names another session.
 *
 * Routes (owner-only, reached through `ctx.connection.fetch`):
 *   GET  /api/conversation-admin/workspaces
 *   GET  /api/conversation-admin/archives
 *   POST /api/conversation-admin/move    { sessionId, workspaceId }
 *   POST /api/conversation-admin/delete  { sessionId, export? }
 *   POST /api/conversation-admin/import  { file, workspaceId }
 */

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Route prefix shared with the browser half. 与浏览器半边共用的路由前缀。 */
const BASE = '/api/conversation-admin'

/** Most events written per append batch. 每次追加写入的最大事件数。 */
const BATCH = 200

/** Archive format written beside the session store. 写在会话存储旁的可复用存档格式。 */
const ARCHIVE_KIND = 'conversation-admin-archive'

/** Most archive files one listing returns. 单次列出返回的存档文件上限。 */
const ARCHIVE_LIST_LIMIT = 200

/** Services this Host half needs. 宿主半边需要的服务。 */
export const inject = ['connection', 'sessionPersistence', 'workspaceRegistry']

/** A refusal with a stable code the browser half maps to localized text. 带稳定错误码的拒绝，浏览器半边据此映射本地化文案。 */
class OpError extends Error {
  /**
   * @param {string} code - stable failure code.
   * @param {string} message - English diagnostic for the Host log and the browser.
   */
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/**
 * Mount the routes.
 * 挂载 HTTP 路由与可选的会话存储、投影缓存依赖。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  // Optional peers: the session store lets a removed conversation leave the
  // sidebar immediately, and the projection cache keeps its title and time.
  // `ctx.get()` answers undefined for a service this plugin does not inject, so
  // both are resolved through injection scopes instead.
  const peers = { sessions: undefined, cache: undefined }
  ctx.inject(['sessions'], (scoped) => {
    peers.sessions = scoped.sessions
    return () => { peers.sessions = undefined }
  }, 'conversation-admin: session store')
  ctx.inject(['sessionProjectionCache'], (scoped) => {
    peers.cache = scoped.sessionProjectionCache
    return () => { peers.cache = undefined }
  }, 'conversation-admin: projection cache')

  const routes = [
    { path: `${BASE}/workspaces`, methods: ['GET'], requestBody: 'buffered', fetch: workspacesRoute(ctx) },
    { path: `${BASE}/archives`, methods: ['GET'], requestBody: 'buffered', fetch: archivesRoute(ctx) },
    { path: `${BASE}/move`, methods: ['POST'], requestBody: 'buffered', fetch: moveRoute(ctx, peers) },
    { path: `${BASE}/delete`, methods: ['POST'], requestBody: 'buffered', fetch: deleteRoute(ctx, peers) },
    { path: `${BASE}/import`, methods: ['POST'], requestBody: 'buffered', fetch: importRoute(ctx, peers) },
  ]
  for (const route of routes) {
    ctx.effect(
      () => ctx.connection.fetch.register(route),
      `conversation-admin: ${route.path}`,
    )
  }
}

/* ------------------------------------------------------------------ routes 路由 */

/**
 * Serve the registered workspaces a conversation can move into or be imported into.
 * 返回已注册的工作区列表，供移动与导入选择。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @returns {(request: Request) => Promise<Response>} route handler.
 */
function workspacesRoute(ctx) {
  return async () => {
    const workspaces = ctx.workspaceRegistry.list().map(workspace => ({
      id: String(workspace.id),
      title: workspace.title,
      path: workspace.path,
    }))
    return ok({ workspaces })
  }
}

/**
 * Serve the stored conversation archives.
 * 列出会话存档目录中的可复用存档文件。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @returns {(request: Request) => Promise<Response>} route handler.
 */
function archivesRoute(ctx) {
  return async () => {
    const directory = await archivesDirectory(ctx.sessionPersistence)
    const archives = []
    let names = []
    try {
      names = await fs.readdir(directory)
    } catch {
      return ok({ directory, archives })
    }
    names = names.filter(name => name.endsWith('.jsonl')).sort().reverse().slice(0, ARCHIVE_LIST_LIMIT)
    for (const name of names) {
      const file = path.join(directory, name)
      try {
        const stat = await fs.stat(file)
        const meta = await readArchiveMeta(file)
        archives.push({
          file: name,
          bytes: stat.size,
          at: meta.at ?? stat.mtimeMs,
          title: meta.title ?? name,
          events: meta.events ?? 0,
        })
      } catch {
        // A file that cannot be read is left out of the listing.
      }
    }
    return ok({ directory, archives })
  }
}

/**
 * Serve one move request.
 * 处理“移动到工作区”请求。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ sessions?: object, cache?: object }} peers - optional services.
 * @returns {(request: Request) => Promise<Response>} route handler.
 */
function moveRoute(ctx, peers) {
  return async (request) => {
    const body = await readJson(request)
    if (body === undefined) return failure('bad-request', 'the request body is not valid JSON')
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : undefined
    const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : undefined
    if (sessionId === undefined || workspaceId === undefined) {
      return failure('bad-request', 'sessionId and workspaceId are required')
    }
    try {
      return ok(await moveSession(ctx, peers, sessionId, workspaceId))
    } catch (error) {
      return handled(ctx, error, 'move')
    }
  }
}

/**
 * Serve one delete request, optionally archiving the conversation first.
 * 处理“删除对话”请求，可选先导出存档。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ sessions?: object, cache?: object }} peers - optional services.
 * @returns {(request: Request) => Promise<Response>} route handler.
 */
function deleteRoute(ctx, peers) {
  return async (request) => {
    const body = await readJson(request)
    if (body === undefined || typeof body.sessionId !== 'string') {
      return failure('bad-request', 'sessionId is required')
    }
    try {
      return ok(await deleteSession(ctx, peers, body.sessionId, body.export !== false))
    } catch (error) {
      return handled(ctx, error, 'delete')
    }
  }
}

/**
 * Serve one import request.
 * 处理“从存档导入”请求。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ sessions?: object, cache?: object }} peers - optional services.
 * @returns {(request: Request) => Promise<Response>} route handler.
 */
function importRoute(ctx, peers) {
  return async (request) => {
    const body = await readJson(request)
    if (body === undefined) return failure('bad-request', 'the request body is not valid JSON')
    if (typeof body.file !== 'string' || typeof body.workspaceId !== 'string') {
      return failure('bad-request', 'file and workspaceId are required')
    }
    try {
      return ok(await importArchive(ctx, peers, body.file, body.workspaceId))
    } catch (error) {
      return handled(ctx, error, 'import')
    }
  }
}

/* -------------------------------------------------------------- operations 操作 */

/**
 * Copy a stored conversation into another workspace, then drop the source.
 * 把对话复制到目标工作区，然后移除源对话。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ sessions?: object, cache?: object }} peers - optional services.
 * @param {string} sessionId - session to move.
 * @param {string} workspaceId - target workspace id.
 * @returns {Promise<{ sessionId: string, workspaceId: string }>} the new session id.
 * @throws {OpError} when the move is refused.
 */
async function moveSession(ctx, peers, sessionId, workspaceId) {
  const persistence = ctx.sessionPersistence
  const target = requireWorkspace(ctx, workspaceId)

  const snapshot = await locate(persistence, sessionId)
  if (snapshot?.location === undefined) throw new OpError('session-not-found', `session '${sessionId}' is not stored`)
  if (snapshot.header.cwd === target.path) {
    throw new OpError('same-workspace', `session '${sessionId}' already belongs to that workspace`)
  }
  await assertIdle(ctx, sessionId)

  const events = await readAllEvents(persistence, sessionId)
  const written = await storeCopy(ctx, peers, persistence, snapshot.header, events, target)

  await forget(ctx, peers, persistence, sessionId)
  return { sessionId: written, workspaceId }
}

/**
 * Permanently delete one conversation, optionally archiving it for later import.
 * 永久删除对话，可选择先写入可复用存档。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ sessions?: object, cache?: object }} peers - optional services.
 * @param {string} sessionId - session to delete.
 * @param {boolean} keepArchive - write a reusable archive before deleting.
 * @returns {Promise<{ sessionId: string, removedLog: boolean, archive?: string }>} the outcome.
 * @throws {OpError} when the deletion is refused.
 */
async function deleteSession(ctx, peers, sessionId, keepArchive) {
  const persistence = ctx.sessionPersistence
  const snapshot = await locate(persistence, sessionId)
  const live = peers.sessions?.get?.(sessionId)
  // A row whose log is already gone can still linger in a view or in a workspace
  // account, so the removal below runs anyway and reports it as already gone.
  const alreadyGone = snapshot === undefined && live === undefined
  await assertIdle(ctx, sessionId)

  let archive
  if (keepArchive && snapshot?.location !== undefined) {
    const events = await readAllEvents(persistence, sessionId)
    archive = await writeArchive(persistence, snapshot.header, events)
  }

  const removedLog = await forget(ctx, peers, persistence, sessionId)
  const result = { sessionId, removedLog }
  if (alreadyGone) result.alreadyGone = true
  if (archive !== undefined) result.archive = archive
  return result
}

/**
 * Recreate a session from one stored archive inside a workspace.
 * 把存档重建为指定工作区中的新对话。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ sessions?: object, cache?: object }} peers - optional services.
 * @param {string} file - archive file name inside the archive directory.
 * @param {string} workspaceId - workspace to import into.
 * @returns {Promise<{ sessionId: string, title: string, events: number }>} the imported session.
 * @throws {OpError} when the archive cannot be imported.
 */
async function importArchive(ctx, peers, file, workspaceId) {
  const persistence = ctx.sessionPersistence
  const target = requireWorkspace(ctx, workspaceId)
  const directory = await archivesDirectory(persistence)
  const name = path.basename(file)
  if (!name.endsWith('.jsonl') || name !== file) throw new OpError('bad-request', 'the archive name is not valid')

  let text
  try {
    text = await fs.readFile(path.join(directory, name), 'utf8')
  } catch (error) {
    throw new OpError('archive-not-found', `archive '${name}' cannot be read: ${text(error)}`)
  }
  const parsed = parseArchive(text)
  if (parsed === undefined) throw new OpError('archive-invalid', `archive '${name}' is not a conversation archive`)

  const written = await storeCopy(ctx, peers, persistence, parsed.header, parsed.events, target)
  return { sessionId: written, title: parsed.title ?? '', events: parsed.events.length }
}

/**
 * Write a copy of one conversation's events into a workspace as a new session.
 * 把一组事件写成目标工作区中的新会话。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ sessions?: object, cache?: object }} peers - optional services.
 * @param {object} persistence - the session persistence service.
 * @param {object} source - header of the source session (or archive header).
 * @param {readonly object[]} events - events to copy.
 * @param {object} target - target workspace entity.
 * @returns {Promise<string>} the new session id.
 * @throws {OpError} when the copy cannot be stored or attached.
 */
async function storeCopy(ctx, peers, persistence, source, events, target) {
  const header = copyHeader(source, randomUUID(), target.path)
  const copied = events.map(event => retarget(event, String(source.id), String(header.id)))

  const created = await persistence.create(header)
  try {
    for (let index = 0; index < copied.length; index += BATCH) {
      await created.append(copied.slice(index, index + BATCH))
    }
    await created.flush()
  } catch (error) {
    await created.close().catch(() => undefined)
    await removeLog(persistence, String(header.id), ctx).catch(() => undefined)
    throw new OpError('copy-failed', `could not store the copied conversation: ${text(error)}`)
  }
  await created.close()

  cacheSnapshot(peers, ctx, header, copied)

  try {
    await target.attachSession(header.id)
  } catch (error) {
    await removeLog(persistence, String(header.id), ctx).catch(() => undefined)
    throw new OpError('attach-failed', `the copy was stored but not added to the workspace: ${text(error)}`)
  }
  return String(header.id)
}

/**
 * Refuse a session that still has running work, using the workspace registry's
 * 借助工作区注册表的活动检查拒绝仍在运行的对话。
 * own activity check (the one archival uses) and restoring the archive flag.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {string} sessionId - session about to change.
 * @throws {OpError} `session-running` when a turn, subagent, job, or reminder runs.
 */
async function assertIdle(ctx, sessionId) {
  const registry = ctx.workspaceRegistry
  let archived = false
  try {
    await registry.archiveSession(sessionId)
    archived = true
  } catch (error) {
    const activity = Array.isArray(error?.activity) ? error.activity : undefined
    if (activity !== undefined && activity.length > 0) {
      const labels = activity.map(entry => entry.kind).join(', ')
      throw new OpError('session-running', `session '${sessionId}' is still running: ${labels}`)
    }
    ctx.logger.warn(`conversation-admin: activity check for '${sessionId}' was inconclusive: ${text(error)}`)
  }
  if (archived) {
    try {
      await registry.unarchiveSession(sessionId)
    } catch (error) {
      ctx.logger.warn(`conversation-admin: could not restore the archive flag of '${sessionId}': ${text(error)}`)
    }
  }
}

/**
 * Drop every reference to a session and delete its stored log.
 * 清除对话的全部引用并删除其存储日志。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ sessions?: object, cache?: object }} peers - optional services.
 * @param {object} persistence - the session persistence service.
 * @param {string} sessionId - session to forget.
 * @returns {Promise<boolean>} whether a stored log was removed.
 */
async function forget(ctx, peers, persistence, sessionId) {
  const droppedLive = dropLive(peers, ctx, sessionId)
  // Let the disposal edge close the backend's write handle before its files go.
  if (droppedLive) await new Promise(resolve => setTimeout(resolve, 100))
  for (const workspace of ctx.workspaceRegistry.list()) {
    if (!workspace.sessionIds.includes(sessionId)) continue
    try {
      await workspace.detachSession(sessionId)
    } catch (error) {
      ctx.logger.warn(`conversation-admin: could not detach '${sessionId}' from workspace '${workspace.id}': ${text(error)}`)
    }
  }
  try {
    await ctx.workspaceRegistry.unpinSession(sessionId)
  } catch {
    // Not pinned: nothing to drop.
  }
  try {
    await ctx.workspaceRegistry.unarchiveSession(sessionId)
  } catch {
    // Not archived, or a provider refused: the log removal still proceeds.
  }
  return await removeLog(persistence, sessionId, ctx)
}

/**
 * Take a live session out of the session store so no view keeps listing it.
 * 把存活会话从会话存储中摘除，避免界面继续列出。
 * @param {{ sessions?: object }} peers - optional services.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {string} sessionId - session to drop from memory.
 * @returns {boolean} whether a live entry was removed.
 */
function dropLive(peers, ctx, sessionId) {
  const sessions = peers.sessions
  const live = sessions?.get?.(sessionId)
  if (live === undefined) return false
  try {
    const entry = typeof sessions.liveEntryFor === 'function' ? sessions.liveEntryFor(live) : undefined
    if (entry !== undefined && typeof entry.detach === 'function') {
      entry.detach()
      return true
    }
    if (entry !== undefined && typeof sessions.detachEntered === 'function') {
      sessions.detachEntered(entry)
      return true
    }
    ctx.logger.warn(`conversation-admin: session '${sessionId}' is live but its store entry cannot be detached`)
  } catch (error) {
    ctx.logger.warn(`conversation-admin: could not drop live session '${sessionId}': ${text(error)}`)
  }
  return false
}

/* ------------------------------------------------------------------ files 存档与文件 */

/**
 * Delete the stored log files of one session.
 * 删除某个会话的存储日志目录。
 * @param {object} persistence - the session persistence service.
 * @param {string} sessionId - session owning the log.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context for warnings.
 * @returns {Promise<boolean>} whether a directory was removed.
 */
async function removeLog(persistence, sessionId, ctx) {
  const snapshot = await locate(persistence, sessionId)
  const location = snapshot?.location
  if (location === undefined || location.kind !== 'jsonl' || typeof location.path !== 'string') return false
  const directory = path.dirname(location.path)
  const leaf = path.basename(directory)
  const project = path.basename(path.dirname(directory))
  // Only remove a session-owned directory inside the persistence root layout:
  // `<root>/--<normalized-cwd>--/<session-id>/<log>` or `<root>/_no-cwd/<session-id>/<log>`.
  const owned = (/^--.*--$/.test(project) || project === '_no-cwd') && leaf.length > 0 && !leaf.includes(path.sep)
  if (!owned) {
    ctx.logger.warn(`conversation-admin: refusing to remove unexpected log directory '${directory}'`)
    return false
  }
  await fs.rm(directory, { recursive: true, force: true })
  return true
}

/**
 * Directory holding the reusable conversation archives: beside the session
 * 计算可复用存档目录（位于会话存储旁）。
 * store, so archives survive plugin reinstalls and app updates.
 * @param {object} persistence - the session persistence service.
 * @returns {Promise<string>} absolute archive directory.
 */
async function archivesDirectory(persistence) {
  const snapshots = await persistence.list().catch(() => [])
  for (const snapshot of snapshots) {
    const location = snapshot?.location
    if (location?.kind !== 'jsonl' || typeof location.path !== 'string') continue
    // `<session-root>/--<cwd>--/<id>/<log>` → `<dsh-home>/conversation-archives`.
    return path.join(path.dirname(path.dirname(path.dirname(path.dirname(location.path)))), 'conversation-archives')
  }
  return path.join(os.homedir(), '.dsh', 'conversation-archives')
}

/**
 * Write one reusable archive of a conversation.
 * 写出一份可复用的对话存档。
 * @param {object} persistence - the session persistence service.
 * @param {object} header - header of the archived session.
 * @param {readonly object[]} events - its events.
 * @returns {Promise<string>} the archive file name.
 */
async function writeArchive(persistence, header, events) {
  const directory = await archivesDirectory(persistence)
  await fs.mkdir(directory, { recursive: true })
  const title = titleOf(events) ?? String(header.cwd ?? header.id)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const slug = sanitize(title).slice(0, 48) || 'conversation'
  const file = `${stamp}__${slug}__${String(header.id).slice(-8)}.jsonl`
  const meta = {
    kind: ARCHIVE_KIND,
    version: 1,
    at: Date.now(),
    title,
    sessionId: String(header.id),
    header,
    events: events.length,
  }
  const body = [JSON.stringify(meta), ...events.map(event => JSON.stringify(event))].join('\n') + '\n'
  await fs.writeFile(path.join(directory, file), body, 'utf8')
  return file
}

/**
 * Read only the metadata line of an archive.
 * 只读取存档的元数据行。
 * @param {string} file - absolute archive path.
 * @returns {Promise<object>} the metadata object.
 */
async function readArchiveMeta(file) {
  const text = await fs.readFile(file, 'utf8')
  const first = text.slice(0, text.indexOf('\n') === -1 ? undefined : text.indexOf('\n'))
  const meta = JSON.parse(first)
  if (meta?.kind !== ARCHIVE_KIND) throw new Error('not a conversation archive')
  return meta
}

/**
 * Parse one archive into its header and events.
 * 解析存档文件为头部与事件列表。
 * @param {string} text - archive contents.
 * @returns {{ header: object, title?: string, events: object[] } | undefined} the parsed archive.
 */
function parseArchive(text) {
  const lines = text.split('\n').filter(line => line.trim().length > 0)
  if (lines.length === 0) return undefined
  let meta
  try {
    meta = JSON.parse(lines[0])
  } catch {
    return undefined
  }
  if (meta?.kind !== ARCHIVE_KIND || typeof meta.header?.id !== 'string') return undefined
  const events = []
  for (const line of lines.slice(1)) {
    try {
      events.push(JSON.parse(line))
    } catch {
      return undefined
    }
  }
  return { header: meta.header, title: typeof meta.title === 'string' ? meta.title : undefined, events }
}

/**
 * Make a title safe for a file name.
 * 把标题转成安全的文件名片段。
 * @param {string} title - conversation title.
 * @returns {string} file-name-safe text.
 */
function sanitize(title) {
  return String(title).replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').replace(/_{2,}/g, '_').trim()
}

/**
 * Read the newest title recorded in a session's events.
 * 从事件中读取最新的会话标题。
 * @param {readonly object[]} events - stored events.
 * @returns {string | undefined} the title.
 */
function titleOf(events) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'session/title') continue
    const title = event.data?.title
    if (typeof title === 'string' && title.length > 0) return title
  }
  return undefined
}

/* ----------------------------------------------------------------- helpers 通用工具 */

/**
 * Read the whole stored event log of a session through a read handle, which
 * 通过只读句柄读取整个会话事件日志。
 * needs no write ownership and therefore works for a session a view holds open.
 * @param {object} persistence - the session persistence service.
 * @param {string} sessionId - session to read.
 * @returns {Promise<readonly object[]>} the stored events.
 */
async function readAllEvents(persistence, sessionId) {
  let handle
  try {
    handle = await persistence.open(sessionId, 'read')
  } catch (error) {
    throw new OpError('session-unreadable', `could not read session '${sessionId}': ${text(error)}`)
  }
  try {
    const result = await handle.read()
    return result.events
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/**
 * Find one stored session: by id first, then by scanning the store, because a
 * 定位会话快照：优先按 id，失败时扫描存储。
 * session whose recorded directory no longer derives the stored path (an
 * ungrouped conversation) is still listed even when a direct lookup misses.
 * @param {object} persistence - the session persistence service.
 * @param {string} sessionId - session to find.
 * @returns {Promise<object | undefined>} the snapshot.
 */
async function locate(persistence, sessionId) {
  const direct = await (async () => {
    try {
      return await persistence.stat(sessionId)
    } catch {
      return undefined
    }
  })()
  if (direct !== undefined && direct !== null) return direct
  const snapshots = await persistence.list().catch(() => [])
  return snapshots.find(snapshot => String(snapshot?.header?.id) === sessionId)
}

/**
 * Resolve one registered workspace or refuse.
 * 解析一个已注册工作区，否则拒绝。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {string} workspaceId - workspace id from the request.
 * @returns {object} the workspace entity.
 * @throws {OpError} `workspace-not-found`.
 */
function requireWorkspace(ctx, workspaceId) {
  const workspace = ctx.workspaceRegistry.get(workspaceId)
  if (workspace === undefined) throw new OpError('workspace-not-found', `no workspace '${workspaceId}' is registered`)
  return workspace
}

/**
 * Build the header of a copied session: same lifecycle identity, new id and the
 * 构造副本会话的头部（新 id 与目标目录）。
 * target workspace's canonical directory.
 * @param {object} source - header of the stored session.
 * @param {string} id - new session id.
 * @param {string} cwd - target workspace directory.
 * @returns {object} the new header.
 */
function copyHeader(source, id, cwd) {
  const header = { version: source.version, id, createdAt: source.createdAt, cwd, isSeeded: source.isSeeded }
  if (source.delegationDepth !== undefined) header.delegationDepth = source.delegationDepth
  if (source.agentPreset !== undefined) header.agentPreset = source.agentPreset
  if (typeof source.parentSession === 'string') header.parentSession = source.parentSession
  return header
}

/**
 * Point an event's own session identity at the copied session. DSH refuses a log
 * 把事件中记录的会话自身 id 改写为副本 id。
 * whose delivery marker names another session, so those records are rewritten
 * with the copy.
 * @param {object} event - stored event.
 * @param {string} fromId - session id the event names.
 * @param {string} toId - id of the copied session.
 * @returns {object} the event, retargeted when it carried a session id.
 */
function retarget(event, fromId, toId) {
  const data = event?.data
  if (data === undefined || data === null || typeof data !== 'object') return event
  const named = data.sessionId
  if (typeof named !== 'string' || named !== fromId) return event
  return { ...event, data: { ...data, sessionId: toId } }
}

/**
 * Refresh the projection cache the sidebar lists titles and times from.
 * 刷新侧边栏读取标题与时间所用的投影缓存。
 * @param {{ cache?: object }} peers - optional services.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {object} header - header of the written session.
 * @param {readonly object[]} events - events written with it.
 */
function cacheSnapshot(peers, ctx, header, events) {
  const cache = peers.cache
  if (cache === undefined) return
  try {
    cache.coldSnapshot(header, 0, events)
  } catch (error) {
    ctx.logger.warn(`conversation-admin: projection cache refresh failed: ${text(error)}`)
  }
}

/**
 * Read a JSON request body.
 * 读取 JSON 请求体。
 * @param {Request} request - incoming request.
 * @returns {Promise<Record<string, unknown> | undefined>} the parsed body.
 */
async function readJson(request) {
  try {
    const value = await request.json()
    return typeof value === 'object' && value !== null ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * Build a success answer.
 * 构造成功响应。
 * @param {object} value - payload.
 * @returns {Response} JSON response.
 */
function ok(value) {
  return json({ ok: true, value })
}

/**
 * Build a failure answer for a known refusal.
 * 构造已知失败响应。
 * @param {string} code - stable code.
 * @param {string} message - English diagnostic.
 * @returns {Response} JSON response.
 */
function failure(code, message) {
  return json({ ok: false, error: { code, message } })
}

/**
 * Answer one operation failure, logging unexpected ones.
 * 把异常转成响应，并记录非预期错误。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {unknown} error - thrown value.
 * @param {string} operation - operation name for the log.
 * @returns {Response} JSON response.
 */
function handled(ctx, error, operation) {
  if (error instanceof OpError) return failure(error.code, error.message)
  ctx.logger.error(`conversation-admin: ${operation} failed`, error)
  return failure('internal', text(error))
}

/**
 * Render an unknown thrown value as text.
 * 把未知异常渲染为文本。
 * @param {unknown} error - thrown value.
 * @returns {string} message text.
 */
function text(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Build a JSON response.
 * 构造 JSON 响应。
 * @param {object} payload - response payload.
 * @returns {Response} JSON response.
 */
function json(payload) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}




