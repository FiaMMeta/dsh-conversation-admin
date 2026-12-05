# Conversation admin / 对话管理

**中文优先**：本插件给 DeepSeek Harness（DSH）补上三件事——把对话**移动到其他工作区**、
**永久删除**不想要的对话、以及在删除前把对话存成**可复用存档**（随时从任意工作区导入回来）。
安装不需要 Git、不需要构建：下载 [`release/dsh-conversation-admin-1.0.0.zip`](release/dsh-conversation-admin-1.0.0.zip)
解压，然后在 DSH 里「插件 → 添加插件…」选这个文件夹即可。完整中文说明见下方[中文说明](#中文说明)。

**English**：moves conversations between workspaces, permanently deletes them, and keeps
reusable archives — installable by unzipping [`release/dsh-conversation-admin-1.0.0.zip`](release/dsh-conversation-admin-1.0.0.zip).

**English** | [中文](#中文说明)

---

## English

### What DSH is missing

DSH can only *archive* a conversation: an archived conversation keeps its log,
stays recoverable, and can never be removed. A conversation's workspace is fixed
by the working directory recorded when it was created, so it cannot be moved
either. This plugin adds both operations.

### Features

- **Move to workspace…** — copy a conversation's history into another workspace
  under the target directory, then drop the original entry.
- **Delete conversation** — remove the stored log, workspace membership, pin, and
  archive flag for good.
- **Reusable archives** — the delete dialog can save the conversation first as one
  text archive, and **Import from archive…** creates a conversation from it in any
  workspace.
- **Three entry points** — the session row “…” menu, a button beside **New
  session**, and the workspace row's right‑click menu.

### Install

**No Git or build step needed** — the repository ships a ready-to-install bundle:

1. Download [`release/dsh-conversation-admin-1.0.0.zip`](release/dsh-conversation-admin-1.0.0.zip)
   (or the `v1.0.0` release asset) and unzip it.
2. In DSH open **Plugins → Add plugin…** and choose the unzipped folder.
3. Enable the plugin row and reload the page.

Source installation (for development) is the same dialog pointed at this
repository folder; from npm, choose the package name `dsh-conversation-admin`.

```text
Plugins → Add plugin… → pick this directory (or the released .zip)
```

The plugin row appears in **Plugins** with its own icon and detail page; enable it
and reload the page.

### Entry points

| Where | Actions |
|---|---|
| Session row “…” / right‑click | Move to workspace… · Delete conversation · Import from archive… |
| Beside **New session** in the sidebar | Import an archive |
| Workspace row right‑click / “…” | Import from archive… (imports into that workspace) |

### Archives

Archives are one text file each, stored beside the session store so they survive
plugin reinstalls and app updates:

```text
<DSH home>/conversation-archives/<timestamp>__<title>__<id tail>.jsonl
```

Line 1 holds the archive metadata (kind, version, title, original session id,
header, event count); every following line is one stored conversation event.
Importing rebuilds a session with a **new session id**, the same history, and the
chosen workspace's directory.

### Requirements and limits

- DSH 0.2.x with the session persistence, workspace, and session‑projection
  plugins mounted (the standard Desktop/Web profile).
- Both operations are refused while the conversation still has running work (its
  turn, a subagent, a background job, or an active reminder).
- A move or import changes the session id; extension state that names the old id
  does not follow the copy.
- Archives hold the conversation log only, not the original bytes of attachments.
- Operating on the conversation you are currently reading leaves that view stale
  until you switch to another conversation or reload.

### License

MIT.

---

## 中文说明

### 补上的 DSH 能力

DSH 本身只能**归档**对话：归档后日志仍在、可恢复，但不能真正删除；而且对话所属工作区
由创建时记录的工作目录决定，也无法移动。本插件补上这两件事。

### 功能

- **移动到工作区…**：把对话历史复制到目标工作区（新会话头部指向目标目录），再移除原条目。
- **删除对话**：彻底删除存储日志、工作区归属、置顶与归档标记。
- **可复用存档**：删除对话框可先保存为一份文本存档；菜单里的**从存档导入…**能把存档在
  任意工作区重建为对话。
- **三个入口**：会话行「…」菜单、侧边栏「新建会话」旁的按钮、工作区行右键菜单。

### 安装

**不需要 Git，也不需要构建**——仓库里带着可直接安装的包：

1. 下载 [`release/dsh-conversation-admin-1.0.0.zip`](release/dsh-conversation-admin-1.0.0.zip)
   （或 `v1.0.0` 发行版附件）并解压。
2. 在 DSH 打开 **插件 → 添加插件…**，选择解压出来的文件夹。
3. 启用插件行，然后刷新页面。

源码安装（开发用）用同一个对话框选择本仓库目录；从 npm 安装则填包名 `dsh-conversation-admin`。

```text
插件 → 添加插件… → 选择本目录（或发布包的 .zip）
```

插件行会带自己的图标与详情页出现在**插件**页；启用后刷新页面即可。

### 入口一览

| 位置 | 可用操作 |
|---|---|
| 会话行「…」/ 右键 | 移动到工作区… · 删除对话 · 从存档导入… |
| 侧边栏「新建会话」旁 | 导入存档 |
| 工作区行右键 /「…」 | 从存档导入…（直接导入到该工作区） |

### 存档

每份存档是一个文本文件，放在会话存储旁边，因此重装插件、升级 DSH 都不会丢：

```text
<DSH 主目录>/conversation-archives/<时间>__<标题>__<id 尾段>.jsonl
```

第一行是元数据（类型、版本、标题、原始会话 id、头部、事件数量），其后每行一个已存事件。
导入会重建一个**新会话 id**、历史相同、工作目录为目标工作区的会话。

### 环境要求与限制

- DSH 0.2.x，且已挂载会话持久化、工作区、会话投影缓存（桌面版/网页版标准配置即是）。
- 对话仍在运行（回合、子代理、后台任务、定时任务）时，移动与删除都会被拒绝。
- 移动或导入会改变会话 id；引用旧 id 的扩展数据（如复制出去的会话链接）不会跟着走。
- 存档只含对话日志，不含附件的原始字节。
- 对「当前正在阅读」的对话执行操作，该视图会失效，切换到其他对话或刷新页面即可。

### 许可

MIT。

### 其他安装方式

- **直接从 GitHub 安装**（DSH 支持 `github:` 规格）：
  ```text
  插件 → 添加插件… → FiaMMeta/dsh-conversation-admin
  ```
  或用发行版附件：<https://github.com/FiaMMeta/dsh-conversation-admin/releases/tag/v1.0.0>
- **从 npm 安装**（发布后）：`dsh-conversation-admin`
- **GitHub 界面语言**：GitHub 自身的中文界面是账号设置项（Settings → Appearance →
  Language → 简体中文），本仓库的内容与说明已全部中英双文。
