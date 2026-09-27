// ============================================================
// CONTENT SCRIPT MARKER — must run FIRST
// ============================================================
// Declares that all modules loaded after this file run inside a content
// script. Shared modules (adapters/index.js) check this marker to skip the
// Free/Pro plan gate: the automation core must run on every supported site
// regardless of plan. Free/Pro only limits which adapter the user can pick
// in the popup UI — see docs/split-0-overview.md §3.2 and docs/split-4-rules.md rule 6.
//
// This file MUST be the first entry in manifest.json content_scripts[0].js
// so the marker is set before any module that might call
// AdapterRegistry.getCurrentAdapter() runs.

window.__RUNCTX_IS_CONTENT_SCRIPT__ = true;
