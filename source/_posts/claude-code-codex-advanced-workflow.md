---
title: 新手如何用 AI 写代码（Part 2）：Claude Code 与 Codex 进阶——先把规矩立好，再让 AI 动手
tags: [AI, Claude Code, Codex, 编程]
date: 2026-12-07 14:00:00
permalink: 2026/12/07/claude-code-codex-advanced-workflow/
cover: /images/covers/claude-code-codex-advanced-workflow.jpg
description: Part 1 装好了 Claude Code，这篇讲进阶用法：CLAUDE.md 与 AGENTS.md 立规矩、plan mode 先想后做、子代理分工、权限与沙箱、MCP 接入、hooks 拦截，以及四条值得绕开的坑。
keywords:
  - Claude Code
  - Codex
  - AI 编程
  - 工作流
categories:
  - 技术教程
---

先给结论：**Part 1 是把 AI 请进来，Part 2 是给它立规矩。** Claude Code 和 Codex 好用不好用的分界线，不在模型多强，而在你有没有提前写清楚“怎么做、什么能碰、什么不能碰”。这篇不讲安装——已经装好的直接往下看，没装的先看 [Part 1：在 VS Code 中配置 Claude Code](https://owo24.com/2026/04/12/vscode-claude-code-setup/)。

提示：文中的作者信息（如 GitHub 用户名、仓库名、机器名、域名、密钥名等）请替换成自己的。

<!-- more -->

## 01｜先立规矩：CLAUDE.md 和 AGENTS.md

每次新开会话，AI 都是失忆的。CLAUDE.md 就是写在纸上的规矩——每会话都读，不用你每次重复解释。

**Claude Code 这样做：**

- 第 1 步：在项目里跑 `/init`，让它根据代码库起草一份 CLAUDE.md，位置在项目根目录（`./CLAUDE.md` 或 `./.claude/CLAUDE.md`）。
- 第 2 步：打开起草的文件，把不对的删掉，把真正重要的留下来——构建命令、测试命令、代码规范、目录结构。写完跑 `/context all`，看“Memory files”里有没有它，有就是加载成功了。
- 第 3 步：随时改。会话里敲 `/memory` 就能打开这些记忆文件改，保存后新开的会话就按新的来。

个人偏好别塞进项目文件：全机通用的放 `~/.claude/CLAUDE.md`，某个项目私有的放 `CLAUDE.local.md`，记得把它加进 `.gitignore`，别提交上去。如果仓库已经有 AGENTS.md，Claude Code 会直接读它代替 CLAUDE.md，不用再建一份。

Codex 那边是一样的思路，文件叫 AGENTS.md：全局 `~/.codex/AGENTS.md`、仓库根目录 `AGENTS.md`、子目录 `AGENTS.md` 自上而下合并，离你工作目录最近的那份最后生效。会话里跑 `/init` 也能生成起草。

**我认为规矩贵在准，不在多。** 官方建议单个 CLAUDE.md 控制在 200 行以内，我自己的体会也一样：写成长篇流水账，AI 反而挑着看、漏着做。真正重要的三五条写死，具体的多步流程挪到 skill 或者 `.claude/rules/` 里按需加载，效果好得多。

## 02｜动手之前先想明白：plan mode

大改动别上来就让 AI 动手，先让它想明白。Claude Code 的 plan mode 就是干这个的：只读探索，读文件、给方案，不动磁盘一根汗毛。

- 做法：会话里敲 `/plan`，后面直接跟任务，比如 `/plan 修登录接口返回 500 的 bug`；或者会话中途按 `Shift+Tab` 切换，直到状态栏出现 `⏸ plan mode on`。
- 成功长什么样：AI 先去读相关代码，然后给你一份改动方案，等你点头它才动手。方案不对就让它改方案，成本只是一次对话，不是半个被改乱的仓库。

Codex 也有对应的姿势：用 `/permissions` 切到 read-only 模式，先聊天、先规划，确认了再切回能改的状态。道理一样：**想清楚再动手，比动手了再返工便宜。**

## 03｜别让主会话背太多东西：子代理和上下文

探索一个大仓库是最费上下文的事。我的做法是把它分出去：让子代理在自己的上下文窗口里翻代码，翻完只把结论摘要报回主会话，主会话只留结论、不留过程。

- 什么时候分：要回答“这个功能在哪实现”“这段逻辑谁在调”这类探索问题时，直接让 AI 派子代理去查，别自己一页页喂文件。
- 上下文满了怎么办：`/compact` 压缩当前对话，换任务用 `/clear` 清空，隔天回来用 `/resume` 接着干。别等 AI 开始胡言乱语才想起来清上下文。

## 04｜权限这道坎：别拿 YOLO 当日常开关

AI 写代码最烦人的不是它不会，而是它每动一下都要问你。Claude Code 的权限分三档：allow（不用问）、ask（必须问）、deny（不许干），deny 优先。授权弹窗点“是的，不再询问”，这条 allow 规则就写进了 `.claude/settings.local.json`，下次不再问。

规则放哪也有讲究，分四档：

| 位置 | 管谁 |
| --- | --- |
| `~/.claude/settings.json` | 你，本机所有项目 |
| `.claude/settings.json` | 项目全体成员，提交进仓库 |
| `.claude/settings.local.json` | 只有你这个项目，Claude 自己写它时会自动 gitignore |
| managed-settings.json | 组织统一管 |

团队共用的规则放进 `.claude/settings.json` 提交，个人例外放进 `.claude/settings.local.json`，别混在一起。

很多人图省事直接上 `claude --dangerously-skip-permissions`，这个命令等于 `--permission-mode bypassPermissions`：整个会话不弹任何确认，文件写、shell 命令、网络请求、MCP 调用全放行。官方只建议在容器、虚拟机这类隔离环境里用，并且明确说它**对提示词注入和误操作不提供任何保护**。AI 读到的网页、issue、README 里藏一句恶意指令，它就直接执行了，没人拦。

值得注意的是，deny 规则和显式 ask 规则在 bypass 模式下仍然生效，而且这个模式只能在启动时决定，中途进不去，Linux/macOS 下用 root 跑还会被直接拒绝。所以我的做法是：先把“从不问”和“一定问”用 allow/ask/deny 写死，再开 auto mode（`claude --permission-mode auto` 或 `Shift+Tab` 切换），让分类器放行常规操作，只把真正拿不准的留给我。

Codex 这边的权限是两套独立的控制，别混成一回事：

- **沙箱**定“技术上能干什么”：`read-only` 只读不改，`workspace-write` 能在工作区内改文件跑命令（本地默认，网络默认关闭），`danger-full-access` 完全不设防，由操作系统强制执行。
- **审批策略**定“什么时候停下来问你”：`on-request` 是沙箱内自动干、越界才问，`never` 是不问。默认组合就是 workspace-write + on-request。
- 工作区内想开网络，要在 `~/.codex/config.toml` 里写：

```toml
[sandbox_workspace_write]
network_access = true
```

而 `codex --dangerously-bypass-approvals-and-sandbox`（别名 `--yolo`）是同时绕过审批和沙箱，名字本身就是警告，只适合容器或一次性虚拟机。

## 05｜让 AI 够得着你的工具：MCP

有些活 AI 不是不会，是够不着——比如查 issue、看监控、读数据库。MCP 就是把外部工具接进来的标准办法。

Claude Code 这样接：

```bash
claude mcp add <名字> <地址或启动命令>
```

- 第 1 步：用 `claude mcp add` 把服务器加上，远程 HTTP、SSE、本地 stdio（比如 `npx` 启动的服务）、WebSocket 都支持。
- 第 2 步：跑 `claude mcp list`，看到 `✔ Connected` 才算接通；看到 `⏸ Pending approval` 说明是项目 `.mcp.json` 里的服务器，要在 `claude` 里接受工作区信任才批准。
- 第 3 步：团队共用就把配置写进项目根目录的 `.mcp.json` 提交进仓库。

Codex 的 MCP 同样配在配置文件里（`~/.codex/config.toml`），和 IDE 扩展、桌面版共用同一份配置，配一次到处都能用。

## 06｜最后一道硬拦截：hooks

CLAUDE.md 写的是“建议”，AI 可以打折扣；hooks 是“门禁”，到了点就强制执行。最常用的是 `PreToolUse`：在工具执行前拦截，不合规的直接拦下来。

比如拦 `rm -rf`，在 `.claude/settings.json` 里配一个 PreToolUse hook，脚本读到命令里有 `rm -rf` 就返回 `"permissionDecision": "deny"`。配完之后，不管 AI 怎么想删，它都删不掉。其他事件也一样：会话开始跑 `SessionStart`，回答结束跑 `Stop`，工具跑完跑 `PostToolUse`。

注意两点：解析 JSON 输入的示例脚本要用 `jq`，先确认机器上有；hooks 可以配在用户、项目、本地、托管多档，项目级的提交进仓库就能团队共用。

## 踩坑合集

**坑一：CLAUDE.md 写成几百行流水账。** 现象：越写越长，AI 反而越不听话，关键的构建命令它偏偏漏掉。原因：文件太长，重点被淹没了。正确做法：200 行以内，只留“每次会话都必须知道的事实”；流程性的东西挪到 skill 或 `.claude/rules/` 里；跑 `/doctor prompt-audit` 查过时和冲突的指令。

**坑二：把 `--dangerously-skip-permissions` 当日常开关。** 现象：图省事全放行，某天 AI 照着一段有问题的指令删了不该删的东西。正确做法：allow/ask/deny 规则先写死，再开 auto mode；YOLO 只进一次性容器。

**坑三：密钥和私人路径写进要提交的配置。** 现象：`CLAUDE.md` 里写了自己的沙箱地址、测试账号，提交后全组都看到了。正确做法：个人东西只放 `CLAUDE.local.md` 和 `.claude/settings.local.json`，这两个默认不进仓库；提交前看一眼 diff。

**坑四：Codex 里把沙箱和审批当一回事。** 现象：`sandbox_mode = "danger-full-access"` 加 `approval_policy = "never"` 一起提交，以为只是“少问几句”，其实等于把整台机器交出去了。正确做法：两套控制分开配，默认 workspace-write + on-request，需要网络再单独开 `network_access`。

## 重要提醒

- CLAUDE.md / AGENTS.md 写了 ≠ AI 一定照做：它只是上下文，不是强制配置，真要硬拦得用 hooks 或 deny 规则。
- plan mode ≠ 不用检查：方案批了也要看 diff，AI 的方案也可能错。
- 沙箱开了 ≠ 网络也开了：Codex 的 workspace-write 默认没有网络，要用再单独开。
- YOLO ≠ 省事：省掉的是确认，不是风险，出事的时候没人替你拦。

## 命令汇总

```bash
/init                  # 生成项目 CLAUDE.md / AGENTS.md 起草
/memory                # 编辑记忆文件，开关自动记忆
/context all           # 检查哪些记忆文件已加载
/plan <任务>           # 进 plan mode，先想后做
/compact               # 压缩上下文
/clear                 # 换任务，清空上下文
/resume                # 恢复之前的会话
/permissions           # 改权限模式
/mcp                   # 管理 MCP 服务器
claude mcp list        # 看 MCP 服务器状态
claude --permission-mode auto   # 开 auto mode，少问常规操作
```

参考资料：[Claude Code 记忆文档](https://code.claude.com/docs/en/memory)、[Claude Code 设置文档](https://code.claude.com/docs/en/settings)、[Claude Code 常用工作流](https://code.claude.com/docs/en/common-workflows)、[Claude Code 子代理文档](https://code.claude.com/docs/en/sub-agents)、[Claude Code Hooks 文档](https://code.claude.com/docs/en/hooks)、[Claude Code MCP 文档](https://code.claude.com/docs/en/mcp)、[Codex 沙箱文档](https://learn.chatgpt.com/docs/sandboxing)、[Codex 审批与安全文档](https://learn.chatgpt.com/docs/agent-approvals-security)、[Codex GitHub 仓库](https://github.com/openai/codex)、[Part 1：在 VS Code 中配置 Claude Code](https://owo24.com/2026/04/12/vscode-claude-code-setup/)

整理日期：2026 年 12 月 7 日。本文仅用于技术分享，命令与配置以官方文档为准，不同版本行为可能有差异，动手前请先看一眼官方页面。

<div class="ai-declaration">AI 声明：本文由 AI 辅助创作，初稿基于公开资料分析生成，经作者审阅、修改后发布；配图由 AI 生成。作者对内容的准确性负责，如有错误，欢迎指正。</div>
