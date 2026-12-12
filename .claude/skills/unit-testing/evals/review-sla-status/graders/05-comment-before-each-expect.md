---
type: regex
target: files
match: not_contains
pattern: '\n(?![ \t]*(//|/?\*|(await )?expect\b|\.|\)|\]|\}))[^\n]*\n(?![ \t]*(//|/?\*|(await )?expect\b|\.|\)|\]|\}))[^\n]*\n[ \t]*(await )?expect[.(]'
weight: 1
---

Every expect (or group of consecutive expects) is preceded by a // comment line (a setup line inside an assertion group is allowed).
