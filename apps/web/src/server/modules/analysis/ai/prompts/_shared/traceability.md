---
id: analysis.shared.traceability
version: 1.0.0
description: Shared repository path traceability rule.
owner: analysis
kind: partial
variables: []
lastReviewed: 2026-11-25
tags:
  - shared
  - traceability
---

Traceability is mandatory: every file, directory, module, route module, class, and function mention with a known repository location MUST be linked as [[path/to/file.ts]] using a path from `allowed_repository_paths`.
For functions/classes/modules, link to the containing file path. If no allowed path is known, write "unknown" instead of inventing a path.
