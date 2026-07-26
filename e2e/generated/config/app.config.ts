export const appConfig = {
  name: 'Runctx E2E App',
  version: '1.0.0-test',
  environment: process.env.NODE_ENV || 'development',
  api: {
    baseUrl: process.env.API_URL || 'http://localhost:3000',
    timeout: 30000,
    retries: 3,
  },
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    name: process.env.DB_NAME || 'e2e_test_db',
    ssl: process.env.DB_SSL === 'true',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  features: {
    enableAnalytics: true,
    enableLogging: true,
    enableCaching: true,
    debugMode: process.env.DEBUG === 'true',
  },
  security: {
    jwtSecret: process.env.JWT_SECRET || 'e2e-test-secret',
    bcryptRounds: 10,
    sessionExpiry: 86400,
    corsOrigins: ['http://localhost:3000', 'http://localhost:3001'],
  },
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    format: 'json',
    outputs: ['console', 'file'],
    filePath: './logs/app.log',
  },
}
