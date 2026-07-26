import { beforeAll, afterAll, afterEach } from '@jest/globals'
import { prisma } from '../src/lib/prisma'
import { redis } from '../src/lib/redis'

// Test environment setup
export const testConfig = {
  database: {
    url: process.env.TEST_DATABASE_URL || 'postgresql://test:test@localhost:5432/test_db',
  },
  redis: {
    url: process.env.TEST_REDIS_URL || 'redis://localhost:6379/1',
  },
  api: {
    baseUrl: process.env.TEST_API_URL || 'http://localhost:3000',
  },
}

// Global test setup
beforeAll(async () => {
  // Clean database
  await prisma.$executeRaw`TRUNCATE TABLE users, posts, comments CASCADE`
  
  // Clear Redis
  await redis.flushall()
  
  console.log('🧪 Test environment initialized')
})

// Clean up after each test
afterEach(async () => {
  await prisma.$executeRaw`TRUNCATE TABLE users, posts, comments CASCADE`
  await redis.flushall()
})

// Global teardown
afterAll(async () => {
  await prisma.$disconnect()
  await redis.quit()
  console.log('🧪 Test environment cleaned up')
})
