/**
 * Conversation admin browser half: entry points for moving a conversation to
 * another workspace, deleting a conversation (optionally keeping a reusable
 * archive), and importing a conversation from a saved archive.
 *
 * 对话管理（浏览器半边）：提供“移动到其他工作区”“删除对话（可选保留可复用存档）”
 * 以及“从存档导入对话”的入口。
 *
 * Entry points:
 *   - the Session row "…" menu: move, delete, import;
 *   - the New-session row: a button that opens the import dialog;
 *   - a Workspace row's right-click menu: import straight into that workspace.
 * The import dialog is one portal-rendered singleton opened imperatively.
 */

window.__ModuleLoader__.load({
  id: 'dsh-conversation-admin',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom/client')
    const h = React.createElement
    const NS = 'conversationAdmin'

    /** Visible copy, one entry per locale this bundle ships. */
    const en = {
      'move.label': 'Move to workspace…',
      'move.title': 'Move “{title}”',
      'move.hint': 'The conversation history is copied into the target workspace and the original entry is removed. The session id changes.',
      'move.empty': 'No other workspace is registered yet.',
      'delete.label': 'Delete conversation',
      'delete.title': 'Delete “{title}” permanently?',
      'delete.hint': 'The stored log is removed and cannot be restored. Archiving keeps a conversation recoverable.',
      'delete.export': 'Save a reusable archive first',
      'delete.export.hint': 'The archive keeps the whole conversation and can be imported again from this menu.',
      'delete.confirm': 'Delete permanently',
      'import.label': 'Import from archive…',
      'import.short': 'Import',
      'import.title': 'Import a conversation',
      'import.hint': 'Pick an archive, then the workspace it belongs in.',
      'import.target': 'Import into which workspace?',
      'import.for': 'Import into “{workspace}”',
      'import.empty': 'No archive yet. Deleting a conversation with “Save a reusable archive first” creates one.',
      'import.entry': '{events} events · {date}',
      'import.done': 'Imported “{title}” into “{workspace}”.',
      'cancel': 'Cancel',
      'close': 'Close',
      'back': 'Back',
      'busy': 'Working…',
      'error.session-running': 'This conversation is still running. Stop the turn first, then try again.',
      'error.session-in-use': 'This conversation is open or still running. Open another conversation, then try again.',
      'error.session-unreadable': 'The stored log of this conversation could not be read: {message}',
      'error.workspace-not-found': 'That workspace no longer exists.',
      'error.session-not-found': 'That conversation is no longer stored.',
      'error.same-workspace': 'The conversation already belongs to that workspace.',
      'error.copy-failed': 'The copy failed: {message}',
      'error.attach-failed': 'The copy was stored but not added to the workspace: {message}',
      'error.archive-not-found': 'That archive cannot be read any more.',
      'error.archive-invalid': 'That file is not a conversation archive.',
      'error.bad-request': 'The request was rejected: {message}',
      'error.internal': 'The operation failed: {message}',
    }

    /** Simplified Chinese copy. */
    const zh = {
      'move.label': '移动到工作区…',
      'move.title': '移动「{title}」',
      'move.hint': '对话历史会复制到目标工作区，原条目随后删除；会话 ID 会变化。',
      'move.empty': '还没有其他工作区。',
      'delete.label': '删除对话',
      'delete.title': '永久删除「{title}」？',
      'delete.hint': '存储的日志会被移除，无法恢复。想留后路请改用归档。',
      'delete.export': '删除前先导出可复用存档',
      'delete.export.hint': '存档保留完整对话，可以随时从这个菜单再导入回来。',
      'delete.confirm': '永久删除',
      'import.label': '从存档导入…',
      'import.short': '导入存档',
      'import.title': '导入存档对话',
      'import.hint': '先选存档，再选要导入到哪个工作区。',
      'import.target': '导入到哪个工作区？',
      'import.for': '导入到「{workspace}」',
      'import.empty': '还没有存档。删除对话时勾选「删除前先导出可复用存档」就会生成。',
      'import.entry': '{events} 条事件 · {date}',
      'import.done': '已把「{title}」导入到「{workspace}」。',
      'cancel': '取消',
      'close': '关闭',
      'back': '返回',
      'busy': '处理中…',
      'error.session-running': '这个对话还在运行中，请先停止当前回合再试。',
      'error.session-in-use': '这个对话正被打开或仍在运行。请切换到别的对话后再试。',
      'error.session-unreadable': '无法读取这个对话的存储日志：{message}',
      'error.workspace-not-found': '目标工作区已不存在。',
      'error.session-not-found': '这个对话已不在存储中。',
      'error.same-workspace': '这个对话已经属于该工作区。',
      'error.copy-failed': '复制失败：{message}',
      'error.attach-failed': '副本已写入但没能加入工作区：{message}',
      'error.archive-not-found': '这个存档已经读不到了。',
      'error.archive-invalid': '这个文件不是对话存档。',
      'error.bad-request': '请求被拒绝：{message}',
      'error.internal': '操作失败：{message}',
    }

    const CSS = `
.ca-item{display:flex;align-items:center;gap:8px;width:100%;min-height:28px;padding:6px 10px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:13px;line-height:1.3;text-align:left;cursor:pointer}
.ca-item:hover,.ca-item:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));outline:none}
.ca-item:disabled{opacity:.55;cursor:default}
.ca-item--danger{color:var(--dsw-alias-label-error,#d03050)}
.ca-head{padding:4px 10px 6px;font-size:11px;line-height:1.35;color:var(--dsw-alias-label-tertiary,#8a8f99)}
.ca-list{max-height:224px;overflow:auto;margin:0;padding:0;list-style:none}
.ca-ws{display:flex;flex-direction:column;gap:1px;width:100%;padding:6px 10px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;text-align:left;cursor:pointer;color:var(--dsw-alias-label-primary,#1f2329);font:inherit}
.ca-ws:hover,.ca-ws:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));outline:none}
.ca-ws__title{font-size:13px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ca-ws__path{font-size:11px;line-height:1.3;color:var(--dsw-alias-label-tertiary,#8a8f99);word-break:break-all}
.ca-row{display:flex;gap:6px;padding:2px 8px 4px}
.ca-check{display:flex;align-items:flex-start;gap:6px;padding:2px 10px 6px;font-size:12px;line-height:1.4;color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer}
.ca-check input{margin:2px 0 0}
.ca-error{margin:2px 8px 4px;padding:6px 8px;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-multi-select,rgba(208,48,80,.1));color:var(--dsw-alias-label-error,#d03050);font-size:12px;line-height:1.35}
.ca-trigger{display:flex;flex:none;align-items:center;justify-content:center;width:22px;height:22px;margin-inline-start:auto;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer}
.ca-trigger:hover,.ca-trigger:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dsw-alias-label-primary,#1f2329);outline:none}
.ca-mask{position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.24))}
.ca-dialog{width:min(460px,100%);max-height:min(560px,calc(100vh - 48px));overflow:auto;padding:16px 18px 12px;border-radius:var(--dsw-radius-lg,12px);border:1px solid var(--dsw-alias-border-l3,rgba(0,0,0,.1));background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:var(--dsw-elevation-prominent,0 12px 40px rgba(0,0,0,.18));color:var(--dsw-alias-label-primary,#1f2329);font-size:13px}
.ca-dialog__title{margin:0 0 6px;font-size:15px;font-weight:600}
.ca-dialog__hint{margin:0 0 10px;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary,#4b5563)}
.ca-dialog__footer{display:flex;justify-content:flex-end;gap:8px;padding-top:8px}
.ca-button{height:30px;padding:0 12px;border:1px solid var(--dsw-alias-border-l3,rgba(0,0,0,.12));border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:13px;cursor:pointer}
.ca-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}
.ca-button:disabled{opacity:.55;cursor:default}
.ca-source{font-size:11px;color:var(--dsw-alias-label-tertiary,#8a8f99);word-break:break-all}
`

    /**
     * Answer one Host failure as visible text.
     * 把宿主返回的失败码转成本地化文案。
     * @param {{code?: string, message?: string}} error - Host failure.
     * @param {(key: string, vars?: object) => string} t - translator.
     * @returns {string} text.
     */
    function errorText(error, t) {
      const code = typeof error?.code === 'string' ? error.code : 'internal'
      const message = typeof error?.message === 'string' ? error.message : ''
      const key = `error.${code}`
      const translated = t(key, { message })
      return translated === key ? t('error.internal', { message: message || code }) : translated
    }

    /**
     * Format one archive timestamp for a row label.
     * 格式化存档时间戳。
     * @param {number} at - epoch milliseconds.
     * @returns {string} local date and time.
     */
    function stampText(at) {
      if (typeof at !== 'number' || !Number.isFinite(at)) return ''
      try {
        return new Date(at).toLocaleString()
      } catch {
        return ''
      }
    }

    /**
     * Call one Host route of this bundle.
     * 调用本插件的宿主路由。
     * @param {string} action - route name.
     * @param {object | undefined} body - JSON body, or undefined for GET.
     * @returns {Promise<{ok: true, value: any} | {ok: false, error: object}>} the answer.
     */
    async function call(action, body) {
      const url = new URL(`api/conversation-admin/${action}`, document.baseURI)
      const init = body === undefined
        ? { method: 'GET' }
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      const response = await fetch(url, init)
      const answer = await response.json().catch(() => undefined)
      if (answer === undefined || typeof answer.ok !== 'boolean') {
        return { ok: false, error: { code: 'internal', message: `unexpected answer (${response.status})` } }
      }
      return answer
    }

    /**
     * One tiny observable for the singleton import dialog.
     * 导入对话框的单例状态存储。
     * @returns {{ open: Function, close: Function, subscribe: Function, get: Function }} the store.
     */
    function createDialogStore() {
      let state = { open: false, workspaceId: undefined, workspaceTitle: undefined }
      const listeners = new Set()
      const publish = () => { for (const listener of [...listeners]) listener() }
      return {
        open(options) {
          state = { open: true, workspaceId: options?.workspaceId, workspaceTitle: options?.workspaceTitle }
          publish()
        },
        close() {
          state = { open: false, workspaceId: undefined, workspaceTitle: undefined }
          publish()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        get() {
          return state
        },
      }
    }

    /**
     * The import dialog: archives, then (when no workspace was preselected) the
     * 导入对话框：先选存档，再（按需）选工作区。
     * target workspace, then the import itself.
     * @param {object} props - store, translator, and refresh callback.
     * @returns {object | null} React element.
     */
    function ImportDialog({ store, t, onImported }) {
      const [, force] = React.useState(0)
      const [archives, setArchives] = React.useState(null)
      const [workspaces, setWorkspaces] = React.useState(null)
      const [pending, setPending] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(undefined)
      const [notice, setNotice] = React.useState(undefined)
      const state = store.get()
      const open = state.open

      React.useEffect(() => store.subscribe(() => force(value => value + 1)), [store])
      React.useEffect(() => {
        if (!open) return undefined
        setPending(null)
        setError(undefined)
        setNotice(undefined)
        setBusy(true)
        call('archives').then((answer) => {
          setBusy(false)
          if (answer.ok) setArchives(answer.value.archives)
          else setError(errorText(answer.error, t))
        }, (cause) => {
          setBusy(false)
          setError(errorText({ code: 'internal', message: String(cause?.message ?? cause) }, t))
        })
        return undefined
      }, [open])
      React.useEffect(() => {
        if (!open || state.workspaceId !== undefined || workspaces !== null) return
        call('workspaces').then((answer) => {
          if (answer.ok) setWorkspaces(answer.value.workspaces)
        }, () => undefined)
      }, [open, state.workspaceId])

      if (!open) return null

      const doImport = (file, workspaceId, title) => {
        setBusy(true)
        setError(undefined)
        call('import', { file: String(file), workspaceId: String(workspaceId) }).then((answer) => {
          setBusy(false)
          if (!answer.ok) {
            setError(errorText(answer.error, t))
            return
          }
          const workspace = (workspaces ?? []).find(item => String(item.id) === String(workspaceId))?.title
            ?? state.workspaceTitle
            ?? ''
          setNotice(t('import.done', { title: title ?? '', workspace: String(workspace) }))
          onImported?.()
        }, (cause) => {
          setBusy(false)
          setError(errorText({ code: 'internal', message: String(cause?.message ?? cause) }, t))
        })
      }

      const list = archives ?? []
      const body = []
      if (notice !== undefined) {
        body.push(h('div', { key: 'notice', className: 'ca-head' }, notice))
      }
      if (pending === null) {
        body.push(h('div', { key: 'hint', className: 'ca-dialog__hint' }, t('import.hint')))
        if (list.length === 0) {
          body.push(h('div', { key: 'empty', className: 'ca-head' }, t('import.empty')))
        } else {
          body.push(h('ul', { key: 'list', className: 'ca-list' }, list.map(archive => h('li', { key: archive.file }, h('button', {
            type: 'button',
            className: 'ca-ws',
            disabled: busy,
            onClick: () => {
              setNotice(undefined)
              if (state.workspaceId !== undefined) {
                doImport(archive.file, state.workspaceId, archive.title)
                return
              }
              setPending(archive)
            },
          }, h('span', { className: 'ca-ws__title' }, archive.title), h('span', { className: 'ca-ws__path' }, t('import.entry', {
            events: String(archive.events),
            date: stampText(archive.at),
          })))))))
        }
      } else {
        body.push(h('div', { key: 'head', className: 'ca-head' }, t('import.target')))
        body.push(h('div', { key: 'pick', className: 'ca-head' }, pending.title))
        const items = workspaces ?? []
        body.push(h('ul', { key: 'targets', className: 'ca-list' }, items.map(workspace => h('li', { key: String(workspace.id) }, h('button', {
          type: 'button',
          className: 'ca-ws',
          disabled: busy,
          onClick: () => doImport(pending.file, workspace.id, pending.title),
        }, h('span', { className: 'ca-ws__title' }, workspace.title), h('span', { className: 'ca-ws__path' }, workspace.path))))))
      }

      const footer = []
      if (pending !== null) {
        footer.push(h('button', {
          key: 'back',
          type: 'button',
          className: 'ca-button',
          disabled: busy,
          onClick: () => { setPending(null); setError(undefined) },
        }, t('back')))
      }
      footer.push(h('button', {
        key: 'close',
        type: 'button',
        className: 'ca-button',
        onClick: () => store.close(),
      }, t('close')))

      return h('div', { className: 'ca-mask', onClick: (event) => { if (event.target === event.currentTarget) store.close() } }, [
        h('style', { key: 'style' }, CSS),
        h('div', { key: 'dialog', className: 'ca-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('import.title') }, [
          h('h2', { key: 'title', className: 'ca-dialog__title' }, state.workspaceTitle === undefined
            ? t('import.title')
            : t('import.for', { workspace: state.workspaceTitle })),
          error === undefined ? null : h('div', { key: 'error', className: 'ca-error', role: 'alert' }, error),
          h('div', { key: 'body' }, body),
          h('div', { key: 'footer', className: 'ca-dialog__footer' }, busy ? [h('span', { key: 'busy', className: 'ca-source' }, t('busy')), ...footer] : footer),
        ]),
      ])
    }

    /**
     * The Session row menu entries: move and delete (with archive), plus import.
     * 会话行菜单项：移动、删除（含存档）与导入。
     * @param {object} props - slot props.
     * @returns {object} React element.
     */
    function SessionMenu(props) {
      const { sessionId, displayTitle, useMenuOpenState } = props
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const setMenuOpen = typeof useMenuOpenState === 'function' ? useMenuOpenState()[1] : () => undefined
      const [view, setView] = React.useState('root')
      const [workspaces, setWorkspaces] = React.useState(null)
      const [keepArchive, setKeepArchive] = React.useState(true)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(undefined)
      const title = typeof displayTitle === 'string' && displayTitle.length > 0 ? displayTitle : String(sessionId)

      const showError = (cause) => {
        setBusy(false)
        setError(errorText({ code: 'internal', message: String(cause?.message ?? cause) }, t))
      }

      const run = (action, body) => {
        setBusy(true)
        setError(undefined)
        call(action, body).then((answer) => {
          if (answer.ok) {
            setMenuOpen(false)
            Promise.resolve(props.refreshSessions?.()).catch(() => undefined)
            return
          }
          setBusy(false)
          setError(errorText(answer.error, t))
        }, showError)
      }

      const openMove = () => {
        setView('move')
        setError(undefined)
        if (workspaces !== null) return
        setBusy(true)
        call('workspaces').then((answer) => {
          setBusy(false)
          if (answer.ok) setWorkspaces(answer.value.workspaces)
          else setError(errorText(answer.error, t))
        }, showError)
      }

      const frames = [
        h('style', { key: 'style' }, CSS),
        error === undefined ? null : h('div', { key: 'error', className: 'ca-error', role: 'alert' }, error),
      ]

      const backItem = () => h('div', { key: 'back', className: 'ca-row' }, h('button', {
        type: 'button',
        className: 'ca-item',
        disabled: busy,
        onClick: () => { setView('root'); setError(undefined) },
      }, busy ? t('busy') : t('back')))

      if (view === 'move') {
        const items = workspaces ?? []
        return h(React.Fragment, null, frames, [
          h('div', { key: 'head', className: 'ca-head' }, t('move.title', { title })),
          h('div', { key: 'hint', className: 'ca-head' }, t('move.hint')),
          items.length === 0
            ? h('div', { key: 'empty', className: 'ca-head' }, t('move.empty'))
            : h('ul', { key: 'list', className: 'ca-list' }, items.map(workspace => h('li', { key: String(workspace.id) }, h('button', {
              type: 'button',
              className: 'ca-ws',
              disabled: busy,
              onClick: () => run('move', { sessionId: String(sessionId), workspaceId: String(workspace.id) }),
            }, h('span', { className: 'ca-ws__title' }, workspace.title), h('span', { className: 'ca-ws__path' }, workspace.path))))),
          backItem(),
        ])
      }

      if (view === 'delete') {
        return h(React.Fragment, null, frames, [
          h('div', { key: 'head', className: 'ca-head' }, t('delete.title', { title })),
          h('div', { key: 'hint', className: 'ca-head' }, t('delete.hint')),
          h('label', { key: 'export', className: 'ca-check' }, [
            h('input', {
              key: 'box',
              type: 'checkbox',
              checked: keepArchive,
              disabled: busy,
              onChange: event => setKeepArchive(event.target.checked),
            }),
            h('span', { key: 'text' }, [
              h('span', { key: 'label', style: { display: 'block' } }, t('delete.export')),
              h('span', { key: 'hint', style: { display: 'block', fontSize: '11px' } }, t('delete.export.hint')),
            ]),
          ]),
          h('div', { key: 'row', className: 'ca-row' }, [
            h('button', {
              key: 'confirm',
              type: 'button',
              className: 'ca-item ca-item--danger',
              disabled: busy,
              onClick: () => run('delete', { sessionId: String(sessionId), export: keepArchive }),
            }, busy ? t('busy') : t('delete.confirm')),
            h('button', {
              key: 'cancel',
              type: 'button',
              className: 'ca-item',
              disabled: busy,
              onClick: () => { setView('root'); setError(undefined) },
            }, t('cancel')),
          ]),
        ])
      }

      return h(React.Fragment, null, frames, [
        h('button', {
          key: 'move',
          type: 'button',
          role: 'menuitem',
          className: 'ca-item',
          onClick: openMove,
        }, t('move.label')),
        h('button', {
          key: 'delete',
          type: 'button',
          role: 'menuitem',
          className: 'ca-item ca-item--danger',
          onClick: () => { setView('delete'); setError(undefined) },
        }, t('delete.label')),
        h('button', {
          key: 'import',
          type: 'button',
          role: 'menuitem',
          className: 'ca-item',
          onClick: () => { setMenuOpen(false); props.openImport?.() },
        }, t('import.label')),
      ])
    }

    /**
     * The button beside New session that opens the import dialog.
     * “新建会话”行旁的导入按钮。
     * @param {object} props - `sidebar.session.action` HOC props.
     * @returns {object} the row content plus the trigger.
     */
    function ImportAction(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const label = t('import.label')
      return h(React.Fragment, null, props.children, h('button', {
        type: 'button',
        className: 'ca-trigger',
        'aria-label': label,
        title: label,
        onClick: (event) => {
          event.preventDefault()
          event.stopPropagation()
          props.openImport?.()
        },
      }, h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }, [
        h('path', { key: 'a', d: 'M8 2v8' }),
        h('path', { key: 'b', d: 'M5 5l3-3 3 3' }),
        h('path', { key: 'c', d: 'M2.5 10v2.5A1.5 1.5 0 0 0 4 14h8a1.5 1.5 0 0 0 1.5-1.5V10' }),
      ])))
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'contextMenus'],
      apply(ctx) {
        const store = createDialogStore()
        const t = (key, vars) => ctx.locale.bind(NS)(key, vars)
        const refresh = () => ctx.sessions.refresh().catch((error) => {
          ctx.logger.warn('conversation-admin: session list refresh failed', error)
        })
        const openImport = (options) => {
          store.open(options)
        }

        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'conversation-admin: dictionaries')

        // The singleton import dialog, portal-rendered into its own host node.
        const host = document.createElement('div')
        host.setAttribute('data-dsh-conversation-admin', 'import-dialog')
        document.body.appendChild(host)
        const root = ReactDOM.createRoot(host)
        root.render(h(ImportDialog, { store, t, onImported: refresh }))
        ctx.effect(() => () => {
          root.unmount()
          host.remove()
        }, 'conversation-admin: import dialog host')

        // Session row menu.
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.menu.item',
          id: 'conversation-admin',
          order: 450,
          locale: NS,
          inject: () => ({ refreshSessions: refresh, openImport: () => openImport() }),
        }, SessionMenu))

        // New-session row: trigger beside the row content.
        ctx.slots.inject('sidebar.session.action', () => ctx.slots.register({
          name: 'sidebar.session.action',
          id: 'conversation-admin-import',
          locale: NS,
          inject: () => ({ openImport: () => openImport() }),
        }, ImportAction))

        // Workspace right-click menu: import straight into that workspace.
        try {
          ctx.effect(() => ctx.contextMenus.register({
            id: 'conversation-admin.workspace-import',
            target: 'workspace',
            order: 340,
            resolve: ({ workspaceId, displayTitle }) => [{
              id: 'import-archive',
              label: t('import.label'),
              separatorBefore: true,
              run: () => openImport({ workspaceId: String(workspaceId), workspaceTitle: String(displayTitle ?? '') }),
            }],
          }), 'conversation-admin: workspace import menu')
        } catch (error) {
          ctx.logger.warn('conversation-admin: workspace import menu is unavailable', error)
        }
      },
    }
  },
})

