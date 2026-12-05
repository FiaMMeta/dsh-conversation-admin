# Publishing / 发布指引

This machine has **no `git`, no `gh`, and no npm token**, so the upload itself has
to run once from a machine that has them (or from this one after installing Git
and logging in). Everything else — repository layout, license, bilingual docs,
metadata, and release artifacts — is already prepared.

本机**没有 `git`、没有 `gh`、也没有 npm 令牌**，所以真正的上传需要在装有它们的机器上
执行（或在本机装好 Git 并登录后执行）。除上传之外的准备工作——仓库结构、许可证、中英文
文档、元数据、发布产物——都已经做好。

Release artifacts / 已生成的发布产物：

```text
dist/dsh-conversation-admin-1.0.0.zip    # installable bundle zip  可直接安装的包
dist/dsh-conversation-admin-1.0.0.tgz    # npm-style tarball  npm 风格压缩包
dist/SHA256SUMS.txt                      # checksums  校验值
```

---

## 1. GitHub

The repository metadata already points at `FiaMMeta` (also in `package.json` →
`repository`/`homepage`/`bugs`).

仓库元数据已指向 `FiaMMeta`（`package.json` 的 `repository`/`homepage`/`bugs` 已同步）。

```bash
cd conversation-admin
git init -b main
git add .
git commit -m "feat: move conversations between workspaces, delete with reusable archives"
git remote add origin git@github.com:FiaMMeta/dsh-conversation-admin.git
git push -u origin main
```

Then publish a release named `v1.0.0` and attach
`dist/dsh-conversation-admin-1.0.0.zip`.

然后在 GitHub 建一个 `v1.0.0` 发行版，把 `dist/dsh-conversation-admin-1.0.0.zip` 作为附件上传。

## 2. npm (the feed DSH plugin indexes read)

The bundle is a normal npm package whose name starts with `dsh-` and whose
`package.json` carries a `dsh` section, so publishing is one command.

本包就是一个普通 npm 包（名字以 `dsh-` 开头，`package.json` 带 `dsh` 段），发布只需一条命令。

```bash
npm login
npm publish --access public
```

`package.json` intentionally has no `private: true`; keep it that way when
publishing. / `package.json` 已刻意不带 `private: true`，发布时请保持原样。

## 3. DeepSeek plugin market / DSH 插件市场

The market indexes published DSH packages, so the npm publish above is the
listing step. To make the entry readable, keep these fields accurate:

市场按已发布的 DSH 包建立索引，所以上面的 npm 发布就是“上架”动作。为保证条目可读，请保持
以下字段准确：

| Field / 字段 | Value / 取值 |
|---|---|
| `name` | `dsh-conversation-admin` |
| `description` | one sentence, both languages in `locale/*.json` |
| `keywords` | `dsh`, `dsh-plugin`, `deepseek-harness`, `conversation`, `workspace`, `archive` |
| `dsh.bundle.patch` | `./cordis.patch.yml` |
| `dsh.client.platform` | `web` |
| `icon` | `./icon.svg` |
| `locale/*.json` | `meta.title`, `meta.description`, `meta.detail` in `en` and `zh` |

After publishing, install from the market (or `Plugins → Add plugin… → npm name`)
to confirm the row, icon, and detail page render.

发布后从市场安装一次（或 `插件 → 添加插件… → 输入 npm 包名`），确认插件行、图标与详情页
正常显示。

## 4. Install without the market / 不经过市场的安装方式

- **From the zip**: `Plugins → Add plugin… → 选择 dsh-conversation-admin-1.0.0.zip`
- **From a folder**: `Plugins → Add plugin… → 选择 conversation-admin 目录`
- **From npm**: `Plugins → Add plugin… → dsh-conversation-admin`

## 5. Release checklist / 发布检查清单

- [ ] `package.json` repository/homepage/bugs point at the real repository
- [ ] `README.md` and `docs/DETAIL.md` render both languages
- [ ] `node --check index.js` and `node --check client.js` pass
- [ ] Installed and enabled locally, the three entry points work
- [ ] `dist/*.zip` and `dist/*.tgz` match the committed sources


