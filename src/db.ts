// Next.js loads .env* automatically. Standalone tsx scripts must
// `import 'dotenv/config'` before importing this module.
import { isLocalPostgresTestTarget } from '@/lib/db-target'
import { requireEnv } from '@/lib/env'
import { PrismaClient } from './generated/prisma'
import { PrismaNeon } from '@prisma/adapter-neon'
import { PrismaPg } from '@prisma/adapter-pg'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

function createPrismaClient() {
  const connectionString = requireEnv('DATABASE_URL')
  if (isLocalPostgresTestTarget()) {
    return new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
  }
  const adapter = new PrismaNeon({ connectionString })
  return new PrismaClient({ adapter })
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
