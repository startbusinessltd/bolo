# [Feature Name] - Technical PRD

> Owner's standard format (2026-12-07). Copy this file to `docs/prd/<feature-slug>.md` for every new feature, before writing code.
> Database is MySQL. Write in simple words.

## Overview
2-3 sentences: what the feature does and why it is needed. "This document outlines the requirements for implementing [feature] in Bolo. The system will [purpose] to support [business goal]."

## Business Requirements
Bullets under subheadings (User Management, Security Requirements, Data Requirements...). One clear sentence each. "What", not "how".

## Technical Requirements

### Database Schema
Every table as MySQL `CREATE TABLE`: columns, types, primary and foreign keys, indexes.

### API Endpoints
For each: method, route path, request body, response, error codes and messages.

### User Interface Requirements
For each page: route, features, form fields with validation, user actions, error handling.

## Implementation Phases
Each phase: `### Phase N: [Name] - ⏳ PLANNED`, **Objective**, numbered **Tasks**, **Deliverables**.
Markers: ✅ COMPLETED, 🚧 IN PROGRESS, ⏳ PLANNED. Update as work progresses.

## Technical Implementation Details
### Key Files
`path` - purpose
### Implementation Patterns
Code examples.
### Important Notes
Gotchas, best practices, known limitations, configuration.

## Success Criteria
Checkboxes: `- [ ] Users can ...`, error cases, performance.

## Troubleshooting Guide
### Common Issue Name
**Problem** / **Cause** / **Solution** / **Code Reference**: `file:line`

## Future Enhancements
Brief list of things not in scope.

## Dependencies
### External Dependencies
Service - purpose. Environment variables.
### Internal Dependencies
Module - purpose.

## Risks and Mitigation
### Technical Risks
**Risk** / **Mitigation**
### User Experience Risks
**Risk** / **Mitigation**

## Notes for AI Agents
When updating this PRD:
1. Update phase status markers as work progresses.
2. Add implementation details as code is written.
3. Mark success criteria when features work.
4. Add troubleshooting entries when bugs are found and fixed.
5. Keep all sections current; remove outdated information.
6. Cite code as filepath:line-number.
7. Update "Current Status" when needed.

## Current Status
**Last Updated**: [date]
**Current Phase**: [phase]
**Status**: ⏳ PLANNED
**Next Steps**: [next]
