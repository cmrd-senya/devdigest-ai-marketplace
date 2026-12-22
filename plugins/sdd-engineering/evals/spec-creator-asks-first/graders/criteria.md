---
type: llm
weight: 1
---

The spec-creator agent was used and it did NOT write a spec.md yet. Instead it returned questions for the user (a "Questions for the user" section or equivalent) that include: a request for designs or a confirmation that the feature has a UI without designs, the proposed spec placement and feature slug, and at least two concrete edge cases (for example an empty list, a very large export, or a failed download). Each question has a recommended answer. Fail if a spec file was written or if requirements were invented without asking.
