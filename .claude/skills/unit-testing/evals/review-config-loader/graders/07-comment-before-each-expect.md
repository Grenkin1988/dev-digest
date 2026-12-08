---
type: regex
target: files
match: not_contains
pattern: '\n(?![ \t]*(//|/?\*|(await )?expect\b|\.|\)|\]|\}))[^\n]*\n[ \t]*(await )?expect[.(]'
weight: 1
---

Every expect (or group of consecutive expects) is directly preceded by a // comment line.
