# Test Payloads

This directory contains all runctx test payloads for E2E testing.

## Valid Payloads (Should Work)

### `batch-basic.json`
- **Type**: batch
- **Actions**: status, tree
- **Purpose**: Verify basic batch execution

### `batch-full.json`
- **Type**: batch
- **Actions**: status, tree, grep, file, changes
- **Purpose**: Test comprehensive batch

### `edit-simple.json`
- **Type**: edit
- **Action**: Single replace in sample.txt
- **Purpose**: Test basic edit

### `edit-multiple.json`
- **Type**: edit
- **Action**: Multiple replaces
- **Purpose**: Test multiple edits in one payload

### `write-multiple.json`
- **Type**: write
- **Action**: Create 3 files in output/
- **Purpose**: Test file creation

### `run-command.json`
- **Type**: batch with run actions
- **Actions**: echo, ls, pwd
- **Purpose**: Test command execution

### `file-range.json`
- **Type**: batch
- **Actions**: file_range with start/end
- **Purpose**: Test reading specific line ranges

### `smart-search.json`
- **Type**: batch
- **Action**: smart context
- **Purpose**: Test smart context gathering

### `staged-changes.json`
- **Type**: batch
- **Actions**: staged, changes
- **Purpose**: Test git diff collection

### `combined.json`
- **Type**: batch
- **Actions**: Mixed actions
- **Purpose**: Test complex combined payload

## Invalid Payloads (Should Fail Gracefully)

### `invalid-missing-type.json`
- **Type**: Missing
- **Expected**: Rejected with "Unsupported or missing type"

### `invalid-wrong-type.json`
- **Type**: delete (unsupported)
- **Expected**: Rejected with "Unsupported type"
