---
tags: [skill-creator]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

We have a small loader, review-config.ts, that reads .devdigest.json from a repo and lets DEVDIGEST_MAX_FINDINGS override maxFindings. Write unit tests for loadReviewConfig in review-config.test.ts (vitest) and confirm they pass.

Input files: review-config.ts
