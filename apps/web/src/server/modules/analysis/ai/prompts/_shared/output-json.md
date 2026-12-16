---
id: analysis.shared.output-json
version: 1.0.0
description: Shared structured JSON output policy.
owner: analysis
kind: partial
variables: []
lastReviewed: 2026-11-25
tags:
  - shared
  - output
---

## OUTPUT
Return the structured object required by the provided JSON schema.
- Do not wrap the response in Markdown or code fences.
- Do not restate field names that the schema already defines.
- Keep identifiers, paths, and code tokens in English.
