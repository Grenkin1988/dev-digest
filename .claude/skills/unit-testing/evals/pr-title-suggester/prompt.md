---
tags: [skill-creator]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

suggest-title.ts asks the LLM for a PR title and falls back to the branch name when something goes wrong. Please cover suggestPrTitle with vitest unit tests (suggest-title.test.ts next to it) and run them.

Input files: suggest-title.ts
