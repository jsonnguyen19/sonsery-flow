# Real-World Test Payloads

This directory contains production-like test scenarios for runctx.

## Categories

### 🏗️ Architecture
- `microservices.json` - Service discovery and API gateway
- `monorepo-structure.json` - Monorepo workspace analysis
- `serverless.json` - Lambda functions and edge computing

### 🎨 Frontend
- `react-component-analysis.json` - React component structure
- `styling-ui.json` - CSS/Tailwind/styled-components
- `routing-navigation.json` - Next.js/React Router
- `state-management.json` - Redux/Zustand/Context

### 🔧 Backend
- `api-integration-test.json` - REST/GraphQL APIs
- `graphql-api.json` - GraphQL schema and resolvers
- `database-schema.json` - Prisma/TypeORM models
- `document-db.json` - MongoDB/Mongoose
- `caching-strategy.json` - Redis/Memcached
- `queue-jobs.json` - Bull/Celery queues

### 🛡️ Security
- `auth-security.json` - Authentication/Authorization
- `security-audit.json` - JWT/encryption/audit
- `compliance-gdpr.json` - GDPR privacy controls

### 🧪 Testing
- `test-coverage.json` - Jest/Vitest coverage
- `api-testing.json` - Integration/contract tests
- `contract-testing.json` - API contract validation
- `performance-benchmark.json` - Load/performance tests

### 🚀 DevOps
- `build-deploy.json` - Build and deployment
- `docker-setup.json` - Docker/Kubernetes configs
- `ci-cd.json` - GitHub Actions pipelines
- `cicd-pipeline.json` - Full CI/CD workflow
- `production-checklist.json` - Pre-deployment checks

### 📊 Data
- `database-seed.json` - Seed scripts and test data
- `data-fetching.json` - SWR/React Query
- `file-upload.json` - Multi-part uploads
- `search-engine.json` - ElasticSearch/Algolia

### 🔄 Integration
- `webhooks-events.json` - Webhook handlers
- `websocket-realtime.json` - Socket.IO/WebSocket
- `notifications.json` - Email/SMS/push
- `monitoring-analytics.json` - Logs/metrics/tracking

### 🎯 Feature
- `feature-development.json` - Feature flags/TODOs
- `ab-testing.json` - A/B experiments
- `multi-tenant.json` - Multi-tenant isolation
- `form-validation.json` - Zod/Yup validation

### 📦 Package
- `package-manager.json` - Dependency management
- `dependency-audit.json` - Security audit
- `i18n-localization.json` - Translation/i18n

### 🏆 Mega Tests
- `batch-mega.json` - Combined 10+ actions
- `batch-deployment-check.json` - Deployment readiness
- `fullstack-edit-batch.json` - Multi-file edits
- `write-fullstack.json` - Full component writes

## Usage

1. Pick a scenario matching your needs
2. Copy the payload: `cat e2e/real-world/<file>.json | clipcopy`
3. Paste into AI chat
4. Watch watchctx execute!

## Expected Outcomes

Each payload should:
- Successfully parse
- Execute without errors
- Return RUNCTX_RESULT with useful data
- Not crash or hang

## Troubleshooting

If a payload fails:
1. Check watchctx is running
2. Verify extension is enabled
3. Check supported site is open
4. Review terminal output for errors
5. Try manual mode (disable automation)
