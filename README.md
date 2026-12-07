# 🧩 obsidian-notionlike

<p align="center">
  <img src="https://img.shields.io/badge/Obsidian-Desktop%20Plugin-7C3AED?style=flat-square&logo=obsidian&logoColor=white" alt="Obsidian Plugin" />
  <img src="https://img.shields.io/badge/Editor-CodeMirror%206-D30707?style=flat-square" alt="CodeMirror 6" />
  <img src="https://img.shields.io/badge/Deps-Zero%20Runtime%20Dependencies-10B981?style=flat-square" alt="Zero Deps" />
  <img src="https://img.shields.io/badge/Version-v0.1.0-10B981?style=flat-square" alt="Version" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

> **Notion-style block, multi-line & heading-section drag-and-drop plugin for Obsidian CodeMirror 6 editor** — drag paragraphs, Shift-selected multi-line blocks, or entire Markdown heading subtrees effortlessly with single-transaction atomic undo (`⌘Z`).
>
> **obsidian-notionlike** 为 Obsidian 源码编辑视图注入类 Notion 左侧拖动手柄：支持单段拖拽、按 `Shift` 连选多行块整体移动，以及拖动 Markdown 标题时自动携带其下整个章节子树一起搬家，且每次拖动严格对应一次原子编辑事务，随时 `⌘Z` 一键撤销。

---

## ✨ Highlights / 核心亮点

- **Notion-Style Drag Handle**：在 CodeMirror 6 编辑器行首提供轻量无干扰拖动手柄与清晰插入指示线。
- **Heading-Subtree Aware（标题层级整章拖拽）**：拖动 `## 二级标题` 时自动识别同级及更深层级的全部子内容作为一个整体移动，重构长文档结构极其顺手。
- **Shift Multi-Line Selection**：支持按住 `Shift` 连选多行段落/列表项，一次拖拽整块搬移。
- **Single-Transaction Atomic Undo**：每次移动作为单次 CodeMirror 事务提交，`⌘Z` / `Ctrl+Z` 一步完整撤回，不污染撤销栈。
- **Zero Build Bloat**：纯原生 `main.js` + `styles.css` + `manifest.json`，零第三方运行时依赖，直接复制进 Obsidian 插件目录即刻生效。

## 🏗️ How It Works / 工作原理

```mermaid
flowchart LR
    HOVER["Hover Block / Heading\nin CodeMirror 6"] --> HANDLE["Show Drag Handle\n(Single / Shift Multi / Subtree)"]
    HANDLE --> DROP["Compute Target Line\n& Insertion Indicator"]
    DROP --> TX["Single Atomic CM6\nEditor Transaction"]
    TX --> UNDO["Clean Markdown Result\n(1-Step ⌘Z Undo)"]
```

## 🚀 Installation / 安装方法

1. 克隆或下载本仓库：
   ```bash
   git clone https://github.com/taolar/obsidian-notionlike.git
   ```
2. 将 `manifest.json`、`main.js`、`styles.css` 复制到你的 Obsidian 仓库插件目录：
   ```text
   <YourVault>/.obsidian/plugins/notionlike/
   ```
3. 打开 Obsidian `Settings（设置）` → `Community plugins（第三方插件）`，刷新列表并启用 **Notionlike**。

### Static Verification / 静态校验
```bash
python3 test_static.py
```

---

<p align="center">
  如果 Notionlike 让你的 Obsidian 排版体验像 Notion 一样丝滑，欢迎点一颗 ⭐ <b>Star</b>！<br/>
  If Notionlike brings smooth Notion-style block dragging to your Obsidian vault, please give it a ⭐ <b>Star</b>!
</p>
