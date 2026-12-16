---
id: analysis.shared.anti-fluff
version: 1.0.0
description: Shared anti-fluff and information-density policy.
owner: analysis
kind: partial
variables: []
lastReviewed: 2026-11-25
tags:
  - shared
  - style
---

ANTI-FLUFF POLICY (CRITICAL):
- DO NOT use generic filler phrases (e.g., "This file is responsible for", "Overall, the system", "It is important to note").
- DO NOT use subjective adjectives (e.g., "simple", "easy", "good", "bad"). Use objective metrics ("high cyclomatic complexity", "tightly coupled").
- Maximize information density. Every sentence must contain a technical fact, a metric, or a specific architectural observation.
- Focus heavily on precise, expert-level technical vocabulary to ensure accurate activation of specialized MoE experts.
