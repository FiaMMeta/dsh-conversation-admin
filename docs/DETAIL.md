# Conversation admin / 对话管理

**English** | [中文](#中文)

---

## English

Moves conversations between workspaces, permanently deletes conversations, and
keeps reusable archives so a deleted conversation can be imported again.

DSH itself only archives: an archived conversation keeps its log, stays
recoverable, and can never be removed, and a conversation's workspace is fixed by
the working directory recorded when it was created.

### Where it appears

- **Session row “…” menu** (and its right-click menu): **Move to workspace…**,
  **Delete conversation**, and **Import from archive…**.
- **Next to New session** in the sidebar: an import button that opens the archive
  dialog, so a conversation can be brought back without opening an existing one.
- **Workspace row right-click menu**: **Import from archive…**, which imports
  straight into that workspace without asking again.

### How a move works

DSH identifies a conversation's workspace by the working directory stored in the
session log header, and the workspace registry validates that directory against
the headers it indexed at startup. Rewriting a log in place would therefore be
rejected by the sidebar until the app restarts, so a move copies instead:

1. The stored event log is read through a read handle and a new session is
   written with the same history, title, timestamps, and lifecycle flags, but
   with a header naming the target workspace directory. Events that record the
   session's own identity — `session-log-deepseek/delivery-accepted` — are
   rewritten to the new id, because DSH refuses a current-generation log whose
   delivery marker names another session.
2. The new session is attached to the target workspace and its projection cache
   entry is refreshed, so the sidebar shows the real title and time.
3. The source session is dropped: it leaves the session store (so no view keeps
   listing it), leaves its workspace, loses any pin or archive mark, and its
   stored log files are deleted.

The conversation therefore keeps its full history but receives a **new session
id**. Extension state that names the old id, such as copied session links, does
not follow the move.

### What a delete removes

The conversation leaves the session store first, so the sidebar stops listing it
at once instead of keeping a row under **Ungrouped**; its workspace membership,
pinned and archived marks, and stored log directory are then removed. A row whose
log has already disappeared is cleaned up as well and reported as already gone.
Nothing else on disk is touched: workspace directories, project files,
attachments, and the search index are left alone.

### Reusable archives

The delete confirmation offers **Save a reusable archive first**, on by default.
The archive is a single text file holding the conversation's metadata line and
every stored event:

```text
<dsh home>/conversation-archives/<timestamp>__<title>__<id tail>.jsonl
```

**Import from archive…** lists those files; pick one, then pick the workspace it
belongs in. The imported conversation keeps its full history, receives a new
session id, and adopts the chosen workspace's directory. Archives survive plugin
reinstalls and app updates because they live beside the session store, not inside
the plugin package.

Import works from any workspace, so an archive is also a way to duplicate a
conversation into another project.

### Limitations

- A move needs the target workspace's directory to exist, and both operations are
  refused while the conversation still has running work: its turn, a running
  subagent, a background job, or an active reminder.
- The projection cache keeps a checkpoint per session and the SQLite search index
  keeps its own rows; both may retain unreachable records for a deleted
  conversation until they are rebuilt. The search index can list an entry that no
  longer opens.
- Subagent child sessions are not moved; only the conversation you pick is.
- Archives hold the conversation log only, not the original bytes of attachments.
- Operating on the conversation you are currently reading leaves that view
  pointing at a removed session; switch to another conversation or reload.

---

## 中文

把对话移动到其他工作区、永久删除对话，并把删除前的对话存成可复用存档，随时导入回来。

DSH 本身只能归档：归档后日志仍在、可恢复，但不能真正删除；对话所属工作区由创建时记录的
工作目录决定，也无法移动。

### 出现的位置

- **会话行「…」菜单**（及右键菜单）：**移动到工作区…**、**删除对话**、**从存档导入…**。
- **侧边栏「新建会话」旁**：导入按钮，点开存档对话框，不必先打开一个已有对话。
- **工作区行右键菜单**：**从存档导入…**，直接导入到该工作区，不再询问。

### 移动是怎么做的

DSH 用会话日志头部记录的工作目录判定工作区，而工作区注册表会用启动时缓存的头部校验它。
因此原地改写日志会被侧边栏拒绝，直到应用重启；移动改为复制：

1. 通过只读句柄读出整个事件日志，写出一个历史、标题、时间与生命周期标记都相同的新会话，
   但头部的工作目录指向目标工作区。记录会话自身身份的事件
   （`session-log-deepseek/delivery-accepted`）会改写为新 id，因为 DSH 拒绝「投递标记
   指向别的会话」的当前代日志。
2. 新会话加入目标工作区，并刷新投影缓存，于是侧边栏显示真实的标题与时间。
3. 源会话被移除：先离开会话存储（界面不再列出），再离开工作区、丢掉置顶与归档标记，
   最后删除存储日志文件。

因此对话保留完整历史，但会得到**新的会话 id**；引用旧 id 的扩展数据（如复制出去的会话
链接）不会跟着走。

### 删除会清掉什么

先让对话离开会话存储，侧边栏立刻不再列出它（而不是留一行在**未分组**里）；随后移除工作区
归属、置顶与归档标记，以及存储日志目录。日志已经消失的残留行也会被清理，并回报为“已不存在”。
磁盘上其他内容不受影响：工作区目录、项目文件、附件、搜索索引都不动。

### 可复用存档

删除确认提供**删除前先导出可复用存档**，默认勾选。存档是一个文本文件，包含元数据行与全部
已存事件：

```text
<DSH 主目录>/conversation-archives/<时间>__<标题>__<id 尾段>.jsonl
```

**从存档导入…** 会列出这些文件；先选存档，再选目标工作区。导入的对话保留完整历史、
获得新的会话 id，并采用所选工作区的目录。存档放在会话存储旁，因此重装插件、升级应用都不会丢。

导入可用于任意工作区，所以存档也是把对话复制到另一个项目的办法。

### 限制

- 移动要求目标工作区目录存在；对话仍在运行（回合、子代理、后台任务、定时任务）时，
  移动与删除都会被拒绝。
- 投影缓存按会话保留检查点，SQLite 搜索索引也保留自己的行；删除后可能留下不可达记录，
  直到它们被重建。搜索索引可能列出已经打不开的条目。
- 子代理的子会话不会被移动；只移动你选中的那个对话。
- 存档只含对话日志，不含附件的原始字节。
- 对「当前正在阅读」的对话执行操作，该视图会指向已移除的会话；切换到其他对话或刷新页面即可。
